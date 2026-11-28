import "reflect-metadata";
import assert from "node:assert/strict";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import { ConfigService } from "@nestjs/config";
import { PrismaClient } from "../src/generated/prisma";
import {
  assertTicketsProcessorSchema,
  ticketsProcessorProfileStatements,
} from "../../scripts/architecture/tickets-processor-db-profile.mjs";
const load = createRequire(__filename);
async function main() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const target = new URL(process.env.DATABASE_URL!);
  assert.equal(target.hostname, "127.0.0.1");
  assert.equal(target.pathname, "/trixus_test_architecture");
  const db = new PrismaClient();
  let worker: PrismaClient | undefined;
  const suffix = randomUUID(),
    role = "trixus_tickets_processor_files_" + randomBytes(6).toString("hex"),
    root = "/tmp/trixus-ticket-files-" + suffix;
  const trigger = "ticket_scan_" + suffix.replaceAll("-", "");
  let installed = false,
    createdRole = false;
  let scanner: { onModuleDestroy(): void } | undefined;
  try {
    const [marker] = await db.$queryRaw<
      Array<{ database: string; marker: string }>
    >`SELECT current_database() AS database,current_setting('trixus.architecture_disposable',true) AS marker`;
    assert.equal(marker.database, "trixus_test_architecture");
    assert.equal(marker.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    assertTicketsProcessorSchema(
      readFileSync(resolve(__dirname, "../prisma/schema.prisma"), "utf8"),
    );
    const password = randomBytes(32).toString("hex");
    await db.$executeRawUnsafe(
      `CREATE ROLE "${role}" LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${password}'`,
    );
    createdRole = true;
    await db.$executeRaw`REVOKE TEMP ON DATABASE trixus_test_architecture FROM PUBLIC`;
    for (const sql of ticketsProcessorProfileStatements({
      role,
      database: "trixus_test_architecture",
      acknowledgeTicketsProcessorAuthority: true,
    }))
      await db.$executeRawUnsafe(sql);
    target.username = role;
    target.password = password;
    worker = new PrismaClient({ datasourceUrl: target.toString() });
    assert.equal(
      (await worker.$queryRaw<Array<{ role: string }>>`SELECT current_user AS role`)[0].role,
      role,
    );
    process.env.TRIXUS_STORAGE_LOCAL_PATH = root;
    const folder = resolve(__dirname, "../dist-services/tickets-processor");
    const { LocalPrivateStorageProvider } = load(
      resolve(folder, "tickets/storage/local-private-storage.provider.js"),
    );
    const { AttachmentSecurityScanner } = load(
      resolve(folder, "tickets/attachment-security-scanner.js"),
    );
    const { TicketAttachmentRescanProcessor } = load(
      resolve(folder, "tickets/ticket-attachment-rescan.processor.js"),
    );
    const { TicketAttachmentCleanupProcessor } = load(
      resolve(folder, "tickets/ticket-attachment-cleanup.processor.js"),
    );
    const { TicketFileReconciliationProcessor } = load(
      resolve(folder, "tickets/ticket-file-reconciliation.processor.js"),
    );
    const { TicketEventOutbox } = load(resolve(folder, "tickets/ticket-event.outbox.js"));
    const storage = new LocalPrivateStorageProvider(),
      av = new AttachmentSecurityScanner(new ConfigService());
    scanner = av;
    assert.equal((await av.readiness()).ok, true);
    const scans = new TicketAttachmentRescanProcessor(
      worker,
      storage,
      av,
      new TicketEventOutbox(
        worker,
        new ConfigService({ TRIXUS_TICKET_EVENT_OUTBOX_ENABLED: "true" }),
      ),
    );
    const cleanup = new TicketAttachmentCleanupProcessor(worker, storage),
      reconcile = new TicketFileReconciliationProcessor(worker);
    const tenant = await db.tenant.create({
      data: { slug: "files-" + suffix, name: "Synthetic files" },
    });
    const ticket = await db.ticket.create({
      data: {
        tenantId: tenant.id,
        number: 1,
        protocol: "FILES-1",
        title: "Synthetic",
        descriptionText: "Synthetic",
        descriptionHtmlSanitized: "<p>Synthetic</p>",
      },
    });
    const old = new Date(Date.now() - 600000),
      clean = Buffer.from("Synthetic clean evidence\n"),
      infected = Buffer.from(
        "X5O!P%@AP[4\\PZX54(P^)7CC)7}$" + "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*",
      );
    async function file(body: Buffer, status: "READY" | "PENDING" = "READY", foreign = false) {
      const id = randomUUID(),
        objectKey = `tenants/${foreign ? "foreign-" + tenant.id : tenant.id}/tickets/${ticket.id}/${id}`;
      await storage.completeUpload({
        objectKey,
        body,
        mimeType: "application/pdf",
        sizeBytes: body.length,
      });
      return db.ticketAttachment.create({
        data: {
          id,
          tenantId: tenant.id,
          ticketId: ticket.id,
          objectKey,
          status,
          storageProvider: "local",
          originalNameSanitized: "synthetic.pdf",
          mimeType: "application/pdf",
          sizeBytes: body.length,
          createdAt: old,
        },
      });
    }
    const cleanFile = await file(clean),
      infectedFile = await file(infected),
      foreign = await file(clean, "READY", true);
    await scans.processPending(100);
    const admitted = await db.ticketAttachment.findUniqueOrThrow({ where: { id: cleanFile.id } });
    assert.equal(admitted.scanStatus, "CLEAN");
    assert.equal(admitted.checksum, createHash("sha256").update(clean).digest("hex"));
    assert.equal(
      (await db.ticketAttachment.findUniqueOrThrow({ where: { id: infectedFile.id } })).scanStatus,
      "BLOCKED",
    );
    assert.equal(
      (await db.ticketAttachment.findUniqueOrThrow({ where: { id: foreign.id } })).scanStatus,
      "BLOCKED",
    );
    assert.equal((await storage.headObject(foreign.objectKey)).exists, true);
    assert.equal(
      await db.ticketHistory.count({
        where: { tenantId: tenant.id, event: "attachment.security.scanned" },
      }),
      3,
    );
    assert.equal(
      await db.outboxEvent.count({
        where: { tenantId: tenant.id, type: "ticket.event.publish.requested" },
      }),
      3,
    );
    // A history failure must roll back the admission and leave durable retry work.
    const held = await file(clean);
    await db.$executeRawUnsafe(
      `CREATE FUNCTION "${trigger}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."tenantId"='${tenant.id}' AND NEW.event='attachment.security.scanned' THEN RAISE EXCEPTION 'synthetic history failure'; END IF; RETURN NEW; END $$`,
    );
    await db.$executeRawUnsafe(
      `CREATE TRIGGER "${trigger}" BEFORE INSERT ON ticket_history FOR EACH ROW EXECUTE FUNCTION "${trigger}"()`,
    );
    installed = true;
    await scans.processPending(100);
    assert.equal(
      (await db.ticketAttachment.findUniqueOrThrow({ where: { id: held.id } })).scanStatus,
      "NOT_SCANNED",
    );
    const heldJob = await db.outboxEvent.findUniqueOrThrow({
      where: {
        tenantId_type_aggregateId: {
          tenantId: tenant.id,
          type: "ticket.attachment.scan.requested",
          aggregateId: "tickets:attachment-scan:" + held.id,
        },
      },
    });
    assert.equal(heldJob.status, "FAILED");
    await db.$executeRawUnsafe(`DROP TRIGGER "${trigger}" ON ticket_history`);
    await db.$executeRawUnsafe(`DROP FUNCTION "${trigger}"()`);
    installed = false;
    await db.outboxEvent.update({ where: { id: heldJob.id }, data: { updatedAt: old } });
    await scans.processPending(100);
    assert.equal(
      (await db.ticketAttachment.findUniqueOrThrow({ where: { id: held.id } })).scanStatus,
      "CLEAN",
    );
    // Late writer: clean once, write afterwards as if the creator died, then sweep watch again.
    const pending = await file(clean, "PENDING");
    await reconcile.processPending(100);
    assert.equal(
      (await db.ticketAttachment.findUniqueOrThrow({ where: { id: pending.id } })).status,
      "REJECTED",
    );
    assert.equal(
      (
        await worker.ticketAttachment.updateMany({
          where: { id: pending.id, status: "PENDING", deletedAt: null },
          data: { status: "READY" },
        })
      ).count,
      0,
    );
    const cleanupJob = await db.outboxEvent.findUniqueOrThrow({
      where: {
        tenantId_type_aggregateId: {
          tenantId: tenant.id,
          type: "ticket.attachments.cleanup.requested",
          aggregateId: "tickets:provisional:attachment:" + pending.id,
        },
      },
    });
    assert.equal(await cleanup.process(cleanupJob.id), true);
    assert.equal((await storage.headObject(pending.objectKey)).exists, false);
    await storage.completeUpload({
      objectKey: pending.objectKey,
      body: clean,
      mimeType: "application/pdf",
      sizeBytes: clean.length,
    });
    await db.outboxEvent.update({ where: { id: cleanupJob.id }, data: { processedAt: old } });
    await reconcile.processPending(100);
    assert.equal(await cleanup.process(cleanupJob.id), true);
    assert.equal((await storage.headObject(pending.objectKey)).exists, false);
    // Crash on attempt 25 becomes observable FAILED, then persistent watch begins a later bounded cycle.
    await db.outboxEvent.update({
      where: { id: cleanupJob.id },
      data: { status: "PROCESSING", attempts: 25, processingAt: old },
    });
    await cleanup.processPending(100);
    assert.equal(
      (await db.outboxEvent.findUniqueOrThrow({ where: { id: cleanupJob.id } })).status,
      "FAILED",
    );
    await db.outboxEvent.update({ where: { id: cleanupJob.id }, data: { updatedAt: old } });
    await reconcile.processPending(100);
    assert.equal(await cleanup.process(cleanupJob.id), true);
    // Invalid staging cannot monopolize the first batch; foreign storage is never touched.
    for (let i = 0; i < 26; i++)
      await db.outboxEvent.create({
        data: {
          tenantId: tenant.id,
          type: "ticket.attachments.staging.v1",
          aggregateId: "poison:" + randomUUID(),
          status: "PROCESSING",
          processingAt: old,
          createdAt: old,
          payload: {
            fencing: "ticket-files-v1",
            ticketId: ticket.id,
            objectKeys: [foreign.objectKey],
          },
        },
      });
    await reconcile.processPending(25);
    await reconcile.processPending(25);
    assert.equal(
      await db.outboxEvent.count({
        where: {
          tenantId: tenant.id,
          type: "ticket.attachments.staging.v1",
          status: "PROCESSING",
          lastError: null,
        },
      }),
      0,
    );
    assert.equal((await storage.headObject(foreign.objectKey)).exists, true);
    // A full first page whose history writes fail must not starve the next valid item.
    const blockedPage = [];
    for (let i = 0; i < 26; i++) {
      const next = await file(clean, "PENDING");
      await db.ticketAttachment.update({
        where: { id: next.id },
        data: { createdAt: new Date(old.getTime() + i) },
      });
      blockedPage.push(next);
    }
    const succeedingId = blockedPage[25].id;
    await db.$executeRawUnsafe(
      `CREATE FUNCTION "${trigger}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."tenantId"='${tenant.id}' AND NEW.event='attachment.upload.interrupted' AND NEW.metadata->>'attachmentId' <> '${succeedingId}' THEN RAISE EXCEPTION 'synthetic poison history'; END IF; RETURN NEW; END $$`,
    );
    await db.$executeRawUnsafe(
      `CREATE TRIGGER "${trigger}" BEFORE INSERT ON ticket_history FOR EACH ROW EXECUTE FUNCTION "${trigger}"()`,
    );
    installed = true;
    await reconcile.processPending(25);
    await reconcile.processPending(25);
    assert.equal(
      (await db.ticketAttachment.findUniqueOrThrow({ where: { id: succeedingId } })).status,
      "REJECTED",
    );
    assert.equal(
      await db.ticketAttachment.count({
        where: { id: { in: blockedPage.slice(0, 25).map((file) => file.id) }, status: "PENDING" },
      }),
      25,
    );
    await db.$executeRawUnsafe(`DROP TRIGGER "${trigger}" ON ticket_history`);
    await db.$executeRawUnsafe(`DROP FUNCTION "${trigger}"()`);
    installed = false;
    for (let i = 0; i < 3; i++) await reconcile.processPending(25);
    assert.equal(
      await db.ticketAttachment.count({
        where: { id: { in: blockedPage.map((file) => file.id) }, status: "PENDING" },
      }),
      0,
    );
    for (const sql of [
      'SELECT "passwordHash" FROM users LIMIT 0',
      "UPDATE tickets SET title=title WHERE false",
      "DELETE FROM outbox_events WHERE false",
      "INSERT INTO tickets DEFAULT VALUES",
      "CREATE TABLE public.prohibited_file_probe(id int)",
    ])
      await assert.rejects(worker.$queryRawUnsafe(sql), /permission denied|42501/i);
    console.log(
      JSON.stringify({
        result: "TICKETS_FILE_PROCESSORS_REAL_PASSED",
        checks: [
          "compiled processor classes use restricted SQL credential",
          "real ClamAV rescan admits only clean bytes with bound checksum",
          "infected and foreign-scope files blocked, foreign storage untouched",
          "real history fault rolls back admission; durable retry recovers",
          "interrupted PENDING upload fenced from READY",
          "late storage write removed by durable tombstone resweep",
          "crash at last cleanup attempt recovered without abandoning watch",
          "26 malformed staging intents cannot starve later reconciliation",
          "25 persistent history failures retain PENDING atomically while pagination reaches the next valid file; failed rows recover after trigger removal",
          "five forbidden SQL mutations/reads denied",
        ],
        limitation:
          "Local synthetic storage, disposable PostgreSQL and pinned ClamAV; activation requires compatible writer handover and preserving tombstones until writers drained",
      }),
    );
  } finally {
    scanner?.onModuleDestroy();
    await worker?.$disconnect();
    if (installed) {
      await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${trigger}" ON ticket_history`);
      await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${trigger}"()`);
    }
    if (createdRole) {
      await db.$executeRawUnsafe(`DROP OWNED BY "${role}"`);
      await db.$executeRawUnsafe(`DROP ROLE "${role}"`);
    }
    await db.$disconnect();
    await rm(root, { recursive: true, force: true });
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
