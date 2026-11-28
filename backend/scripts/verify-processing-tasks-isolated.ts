import "reflect-metadata";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { PrismaClient } from "../src/generated/prisma";
import { seedTenantRoles } from "../src/platform/tenant-role-seed";
import { PlanEntitlementService } from "../src/platform/plan-entitlement.service";
import { ControlEntitlementsService } from "../src/control/control-entitlements.service";
import { CONTROL_FEATURE_KEYS, CONTROL_LIMIT_KEYS } from "../src/control/control-policy";
import { TasksService, TASK_DEFAULT_SETTINGS } from "../src/tasks/tasks.service";
import { TasksWorker } from "../src/tasks/tasks.worker";
import { TaskSmtpService, TaskSmtpFailure } from "../src/tasks/task-smtp";
import type { TaskInput } from "../src/tasks/task-contract";
import { processingProofDatabase } from "./processing-proof-profile";
async function main() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const u = new URL(process.env.DATABASE_URL!);
  assert.equal(u.hostname, "127.0.0.1");
  assert.equal(u.pathname, "/trixus_test_architecture");
  const db = new PrismaClient();
  let api: PrismaClient | undefined, peer: PrismaClient | undefined;
  try {
    const [marker] = await db.$queryRaw<
      Array<{ marker: string }>
    >`SELECT current_setting('trixus.architecture_disposable',true) marker`;
    assert.equal(marker.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    const suffix = randomUUID(),
      tenant = await db.tenant.create({
        data: { name: "Tasks physical", slug: "tasks-physical-" + suffix },
      }),
      roles = await seedTenantRoles(db as never, tenant.id);
    async function member(tag: string) {
      const user = await db.user.create({
        data: {
          name: tag,
          email: tag + suffix + "@tasks.invalid",
          passwordHash: "unused-synthetic",
        },
      });
      return db.tenantMembership.create({
        data: { tenantId: tenant.id, userId: user.id, roleId: roles.tenant_admin.id },
      });
    }
    const creator = await member("creator"),
      responsible = await member("responsible");
    await new ControlEntitlementsService(db as never).save(
      tenant.id,
      {
        expectedRevision: 0,
        mode: "legacy",
        reason: "Tasks owned proof",
        features: Object.fromEntries(CONTROL_FEATURE_KEYS.map((k) => [k, true])),
        limits: Object.fromEntries(CONTROL_LIMIT_KEYS.map((k) => [k, 1000])),
      },
      { userId: creator.userId, platformRole: "ADMIN" } as never,
    );
    const connection = await db.messagingConnection.create({
      data: {
        tenantId: tenant.id,
        name: "Synthetic",
        providerType: "DEVELOPMENT",
        status: "CONNECTED",
        serviceEnabled: true,
      },
    });
    const contact = await db.contact.create({
      data: {
        tenantId: tenant.id,
        name: "Recipient",
        phone: "5511999999999",
        normalizedPhone: "5511999999999",
        email: "recipient@tasks.invalid",
        instanceIds: [connection.id],
      },
    });
    const config = new ConfigService({
        TRIXUS_TASKS_ENABLED: "true",
        TRIXUS_TASKS_WORKER_ENABLED: "true",
        TASKS_SMTP_ENCRYPTION_KEY: "ab".repeat(32),
      }),
      smtp = new TaskSmtpService(config),
      accountId = randomUUID();
    await db.taskSmtpAccount.create({
      data: {
        id: accountId,
        tenantId: tenant.id,
        name: "Synthetic SMTP",
        host: "smtp.tasks.invalid",
        port: 2525,
        secure: true,
        username: "synthetic",
        fromAddress: "sender@tasks.invalid",
        fromName: "Proof",
        credential: smtp.encrypt("synthetic-secret", tenant.id, accountId),
      },
    });
    const settings = {
      ...TASK_DEFAULT_SETTINGS,
      whatsappEnabled: true,
      emailEnabled: true,
      defaultSmtpAccountId: accountId,
    };
    await db.taskSettings.create({ data: { tenantId: tenant.id, payload: settings } });
    api = new PrismaClient({ datasourceUrl: await processingProofDatabase(db, "tasks") });
    peer = new PrismaClient({
      datasourceUrl: await processingProofDatabase(db, "tasks-processor"),
    });
    const tasks = new TasksService(
        api as never,
        config,
        new PlanEntitlementService(api as never),
        smtp,
      ),
      workerTasks = new TasksService(
        peer as never,
        config,
        new PlanEntitlementService(peer as never),
        smtp,
      );
    const actor = {
      tenantId: tenant.id,
      membershipId: creator.id,
      userId: creator.userId,
      roleId: creator.roleId,
      roleKey: "tenant_admin",
      platformRole: "USER",
    } as never;
    smtp.verify = async () => ({ verified: true });
    const configured = await tasks.smtpSave(
      undefined,
      {
        name: "Restricted API SMTP",
        host: "smtp.tasks.invalid",
        port: 2525,
        secure: true,
        username: "synthetic",
        password: "synthetic-configuration-secret",
        fromAddress: "sender@tasks.invalid",
        fromName: "Proof",
        active: true,
      },
      actor,
    );
    assert.equal(configured.validationStatus, "validated");
    assert.ok(
      (await db.platformAuditLog.count({
        where: { tenantId: tenant.id, targetId: configured.id },
      })) >= 2,
    );
    await assert.rejects(api.$queryRawUnsafe('SELECT "metadataJson" FROM platform_audit_logs'));
    const smtpAccepted: string[] = [],
      whatsappAccepted: string[] = [];
    let smtpAmbiguous = false;
    // Only transports are simulated; authorization, encryption, recurrence, claims,
    // messages, outbox, histories and reconciliation use the real restricted SQL role.
    smtp.send = async (_account, _password, message) => {
      smtpAccepted.push(message.deliveryId);
      if (smtpAmbiguous) throw new TaskSmtpFailure(true);
    };
    const outbound = {
      dispatchMessage: async (id: string) => {
        whatsappAccepted.push(id);
        await db.message.update({
          where: { id },
          data: { status: "SENT", providerMessageId: "synthetic-" + id },
        });
        return true;
      },
    };
    const worker = new TasksWorker(
      workerTasks,
      outbound as never,
      { publish: () => undefined } as never,
    );
    const start = new Date(Date.now() + 60000),
      now = new Date(start.getTime() + 1);
    const input = (title: string): TaskInput => ({
      title,
      description: "Owned synthetic proof",
      type: "email",
      assignedMembershipId: responsible.id,
      priority: "medium",
      status: "active",
      recurrence: {
        frequency: "daily",
        interval: 1,
        weekdays: [],
        monthDays: [],
        startAt: start.toISOString(),
        timezone: "America/New_York",
        maxOccurrences: 3,
      },
      audience: {
        mode: "contacts",
        selection: "fixed",
        contactIds: [contact.id],
        groupIds: [],
        conditions: [],
      },
      channels: {
        popup: false,
        bell: false,
        whatsapp: {
          enabled: true,
          connectionId: connection.id,
          message: "Synthetic",
          leadMinutes: 0,
          recipientMode: "audience",
        },
        email: {
          enabled: true,
          smtpAccountId: accountId,
          subject: "Synthetic",
          body: "Synthetic",
          leadMinutes: 0,
          recipientMode: "audience",
        },
      },
    });
    const created = await tasks.create(input("Positive"), actor);
    for (const setting of [
      { TRIXUS_TASKS_ENABLED: "false", TRIXUS_TASKS_WORKER_ENABLED: "true" },
      { TRIXUS_TASKS_ENABLED: "true", TRIXUS_TASKS_WORKER_ENABLED: "false" },
    ]) {
      const off = new TasksService(
        peer as never,
        new ConfigService(setting),
        workerTasks.entitlements,
        smtp,
      );
      assert.deepEqual(await new TasksWorker(off, outbound as never, {} as never).runOnce(now), {
        disabled: true,
        prepared: 0,
        delivered: 0,
      });
    }
    await worker.runOnce(now);
    await worker.runOnce(now);
    assert.equal(smtpAccepted.length, 1);
    assert.equal(whatsappAccepted.length, 1);
    const occurrences = await db.taskOccurrence.findMany({
      where: { taskId: created.id },
      orderBy: { dueAt: "asc" },
    });
    assert.equal(occurrences.length, 3);
    const deliveries = await db.taskDelivery.findMany({
      where: { tenantId: tenant.id, occurrenceId: occurrences[0].id },
    });
    assert.equal(deliveries.length, 2);
    assert.ok(deliveries.every((x) => x.status === "sent"));
    assert.equal(
      (await db.taskOccurrence.findUniqueOrThrow({ where: { id: occurrences[0].id } })).status,
      "completed",
    );
    assert.equal(
      (await db.taskDefinition.findUniqueOrThrow({ where: { id: created.id } })).status,
      "active",
    );
    const disabled = await tasks.create(input("Disabled channels"), actor);
    await db.taskSettings.update({
      where: { tenantId: tenant.id },
      data: { payload: { ...settings, whatsappEnabled: false, emailEnabled: false } },
    });
    await worker.runOnce(now);
    assert.equal(smtpAccepted.length, 1);
    assert.equal(whatsappAccepted.length, 1);
    const cancelled = await db.taskDelivery.findMany({
      where: { tenantId: tenant.id, occurrence: { taskId: disabled.id } },
    });
    assert.equal(cancelled.length, 2);
    assert.ok(
      cancelled.every((x) => x.status === "cancelled" && x.lastError === "TASK_CHANNEL_DISABLED"),
    );
    await db.taskSettings.update({ where: { tenantId: tenant.id }, data: { payload: settings } });
    const inactive = await tasks.create(input("Inactive responsible"), actor);
    await db.tenantMembership.update({
      where: { id: responsible.id },
      data: { status: "DISABLED" },
    });
    await worker.runOnce(now);
    assert.equal(
      (await db.taskDefinition.findUniqueOrThrow({ where: { id: inactive.id } })).status,
      "paused",
    );
    assert.equal(
      await db.taskDelivery.count({ where: { occurrence: { taskId: inactive.id } } }),
      0,
    );
    assert.equal(smtpAccepted.length, 1);
    await db.tenantMembership.update({ where: { id: responsible.id }, data: { status: "ACTIVE" } });
    const uncertainInput = input("SMTP uncertainty");
    uncertainInput.channels.whatsapp.enabled = false;
    const uncertain = await tasks.create(uncertainInput, actor);
    smtpAmbiguous = true;
    await worker.runOnce(now);
    await worker.runOnce(now);
    assert.equal(smtpAccepted.length, 2);
    const ambiguous = await db.taskDelivery.findFirstOrThrow({
      where: { occurrence: { taskId: uncertain.id } },
    });
    assert.equal(ambiguous.status, "ambiguous");
    assert.equal(ambiguous.lastError, "TASK_DELIVERY_OUTCOME_UNKNOWN");
    await db.taskDefinition.updateMany({
      where: { tenantId: tenant.id },
      data: { status: "paused" },
    });
    const dstInput = input("DST preserved");
    dstInput.recurrence = {
      ...dstInput.recurrence,
      startAt: "2030-03-09T14:00:00.000Z",
      timezone: "America/New_York",
    };
    dstInput.channels.whatsapp.enabled = false;
    dstInput.channels.email.enabled = false;
    const dst = await tasks.create(dstInput, actor);
    await worker.runOnce(new Date("2030-03-09T14:00:00.001Z"));
    const dstRows = await db.taskOccurrence.findMany({
      where: { taskId: dst.id },
      orderBy: { dueAt: "asc" },
    });
    assert.deepEqual(
      dstRows.map((x) => x.dueAt.toISOString()),
      ["2030-03-09T14:00:00.000Z", "2030-03-10T13:00:00.000Z", "2030-03-11T13:00:00.000Z"],
    );
    await tasks.completeOccurrence(dstRows[0].id, actor);
    assert.equal(
      (await db.taskDefinition.findUniqueOrThrow({ where: { id: dst.id } })).status,
      "active",
    );
    process.stdout.write(
      JSON.stringify({
        restrictedApiAndWorker: true,
        smtpConfigurationAuditWithoutPayloadRead: true,
        flagsIndependentlyDisabled: true,
        seriesOccurrences: 3,
        dstSqlOccurrencesVerified: true,
        completeOccurrenceKeepsSeries: true,
        deliveredOnce: { smtp: 1, whatsapp: 1 },
        channelDisabledNoSend: true,
        inactiveResponsiblePaused: true,
        ambiguousSmtpNotRepeated: true,
        transports: "synthetic adapters; not external SMTP/WhatsApp certification",
      }) + "\n",
    );
  } finally {
    await api?.$disconnect();
    await peer?.$disconnect();
    await db.$disconnect();
  }
}
void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
