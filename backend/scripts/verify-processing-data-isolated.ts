import "reflect-metadata";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { promises as fs, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve, dirname } from "node:path";
import { PrismaClient } from "../src/generated/prisma";
import { reconcileTenant, reconciliationDelta } from "../src/processing/tenant-reconciliation";
import { manifestTenantFiles } from "../src/processing/file-manifest";
import { ControlEntitlementsService } from "../src/control/control-entitlements.service";
import { CONTROL_FEATURE_KEYS, CONTROL_LIMIT_KEYS } from "../src/control/control-policy";
const load = createRequire(__filename);
async function main() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  const db = new PrismaClient();
  let old: PrismaClient | undefined;
  const root = "/tmp/l08-data-" + randomUUID();
  try {
    const [marker] = await db.$queryRaw<
      Array<{ marker: string }>
    >`SELECT current_setting('trixus.architecture_disposable',true) marker`;
    assert.equal(marker.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    const folder = resolve(__dirname, "../l08-nminusone-chat"),
      manifest = JSON.parse(readFileSync(resolve(folder, "artifact-manifest.json"), "utf8"));
    assert.equal(
      manifest.schemaSha256,
      "73e87e4cb8ad0b75522de3a345c360df88c9c3cc30a43db1a32dcbb957a6c212",
    );
    const oldSchema = readFileSync(resolve(folder, "generated/prisma/schema.prisma"), "utf8");
    assert.ok(!oldSchema.includes("model ProcessorOwnership"));
    const Old = load(resolve(folder, "generated/prisma")).PrismaClient;
    old = new Old({ datasourceUrl: process.env.DATABASE_URL });
    const suffix = randomUUID(),
      tenant = await db.tenant.create({ data: { name: "N/N-1 proof", slug: "nn1-" + suffix } }),
      foreign = await db.tenant.create({
        data: { name: "Foreign proof", slug: "nn1-foreign-" + suffix },
      });
    const actor = await db.user.create({
      data: { email: suffix + "@nn1.invalid", passwordHash: "synthetic-unused", name: "Proof" },
    });
    const accessRole = await db.role.create({
      data: { tenantId: tenant.id, key: "tenant_admin", name: "Proof access" },
    });
    await db.tenantMembership.create({
      data: { tenantId: tenant.id, userId: actor.id, roleId: accessRole.id },
    });
    await db.user.update({
      where: { id: actor.id },
      data: { avatarUrl: "data:text/plain;base64,c2hhcmVkLWF2YXRhcg==" },
    });
    const historicalPlan = await db.plan.create({
        data: { code: "OLD-" + suffix, name: "Historical", features: {}, limits: {} },
      }),
      currentPlan = await db.plan.create({
        data: { code: "CURRENT-" + suffix, name: "Current", features: {}, limits: {} },
      });
    await db.planVersion.create({
      data: { planId: historicalPlan.id, number: 1, snapshot: { historical: true } },
    });
    const subscription = await db.tenantSubscription.create({
      data: {
        tenantId: tenant.id,
        planId: currentPlan.id,
        currentPeriodEnd: new Date("2031-01-01Z"),
        featuresSnapshot: {},
        limitsSnapshot: {},
      },
    });
    await db.subscriptionHistory.create({
      data: {
        tenantId: tenant.id,
        subscriptionId: subscription.id,
        previousPlanId: historicalPlan.id,
        nextPlanId: currentPlan.id,
        reason: "Owned historical context",
      },
    });
    await new ControlEntitlementsService(db as never).save(
      tenant.id,
      {
        expectedRevision: 0,
        mode: "legacy",
        reason: "Owned disposable N/N-1",
        features: Object.fromEntries(CONTROL_FEATURE_KEYS.map((k) => [k, true])),
        limits: Object.fromEntries(CONTROL_LIMIT_KEYS.map((k) => [k, 1000])),
      },
      { userId: actor.id, platformRole: "ADMIN" } as never,
    );
    const baseline = await reconcileTenant(db, tenant.id);
    assert.ok(Object.keys(baseline.tables).length >= 85);
    assert.equal(baseline.relationScopeCandidates.length, 0);
    const contact = await db.contact.create({
      data: {
        tenantId: tenant.id,
        name: "Synthetic",
        phone: "5511999999999",
        normalizedPhone: "5511999999999",
      },
    });
    const conversation = await db.conversation.create({
      data: { tenantId: tenant.id, contactId: contact.id },
    });
    const body = Buffer.from("legitimate new content"),
      sha = createHash("sha256").update(body).digest("hex"),
      key = `tenants/${tenant.id}/messages/new-object.bin`;
    await fs.mkdir(dirname(resolve(root, key)), { recursive: true });
    await fs.writeFile(resolve(root, key), body);
    const message = await db.message.create({
      data: {
        tenantId: tenant.id,
        conversationId: conversation.id,
        direction: "OUTBOUND",
        content: "N write",
        mediaStorageKey: key,
        mediaSha256: sha,
        mediaSize: body.length,
        mediaState: "READY",
      },
    });
    const commercial = await db.commercialPlan.create({
      data: {
        ownerTenantId: tenant.id,
        code: "NN1",
        name: "Exact cents",
        priceCents: 1999999999,
        composition: [{ nested: { snapshot: "preserved", priceCents: 1999999999 } }],
      },
    });
    await db.tenantUsageSnapshot.create({
      data: {
        tenantId: tenant.id,
        periodStart: new Date("2026-11-01Z"),
        periodEnd: new Date("2026-12-01Z"),
        metric: "exact-count",
        value: 9007199254740993n,
      },
    });
    await Promise.all(
      Array.from({ length: 8 }, () =>
        db.conversationProtocolCounter.upsert({
          where: { tenantId: tenant.id },
          create: { tenantId: tenant.id, lastNumber: 1 },
          update: { lastNumber: { increment: 1 } },
        }),
      ),
    );
    await db.outboxEvent.create({
      data: {
        tenantId: tenant.id,
        type: "nn1.proof",
        aggregateId: message.id,
        payload: { version: 1, messageId: message.id },
      },
    });
    await db.quickReply.create({
      data: {
        tenantId: tenant.id,
        title: "Inline",
        shortcut: "nn1",
        normalizedShortcut: "nn1",
        content: "file",
        attachmentDataUrl: "data:text/plain;base64," + body.toString("base64"),
      },
    });
    await db.planVersion.create({
      data: { planId: historicalPlan.id, number: 2, snapshot: { historical: true, revision: 2 } },
    });
    const afterN = await reconcileTenant(db, tenant.id),
      delta = reconciliationDelta(baseline, afterN);
    assert.ok(delta.some((x) => x.table === "commercial_plans"));
    assert.ok(delta.some((x) => x.table === "referenced_plan_versions"));
    assert.equal(afterN.tables.commercial_plans.rows[0].exactValues.priceCents, "1999999999");
    assert.equal(
      afterN.tables.tenant_usage_snapshots.rows[0].exactValues.value,
      "9007199254740993",
    );
    assert.equal(
      (await db.tenantUsageSnapshot.findFirstOrThrow({ where: { tenantId: tenant.id } })).value,
      9007199254740993n,
    );
    assert.equal(
      (await db.conversationProtocolCounter.findUniqueOrThrow({ where: { tenantId: tenant.id } }))
        .lastNumber,
      8,
    );
    assert.equal(
      (await old!.message.findUniqueOrThrow({ where: { id: message.id } })).content,
      "N write",
    );
    assert.equal(
      (await old!.commercialPlan.findUniqueOrThrow({ where: { id: commercial.id } })).priceCents,
      1999999999,
    );
    const oldPolicy = load(resolve(folder, "control/control-policy.js"));
    assert.equal((await oldPolicy.readControlPolicy(old, tenant.id)).features.chat, true);
    const beforeRollbackFiles = await manifestTenantFiles(db, tenant.id, {
      messages: root,
      tickets: root,
    });
    assert.equal(beforeRollbackFiles.filter((x) => x.state === "verified").length, 1);
    assert.equal(beforeRollbackFiles.filter((x) => x.state === "unreferenced").length, 0);
    assert.equal(
      beforeRollbackFiles.find((x) => x.kind === "object")!.referenceStates[0].state,
      "READY",
    );
    // Software rollback reads and writes the expanded schema; never revert the database or files.
    await old!.message.update({
      where: { id: message.id },
      data: { content: "N-1 subsequent write" },
    });
    const afterOld = await reconcileTenant(db, tenant.id),
      oldDelta = reconciliationDelta(afterN, afterOld);
    assert.deepEqual([...new Set(oldDelta.map((x) => x.table))], ["messages"]);
    assert.equal(await fs.readFile(resolve(root, key), "utf8"), body.toString());
    assert.equal(afterOld.tables.outbox_events.count, afterN.tables.outbox_events.count);
    assert.equal(
      afterOld.tables.control_policy.rows[0].sha256,
      afterN.tables.control_policy.rows[0].sha256,
    );
    assert.ok(beforeRollbackFiles.some((x) => x.owner === "users" && x.kind === "database-inline"));
    await db.user.update({ where: { id: actor.id }, data: { status: "DISABLED" } });
    assert.ok(
      reconciliationDelta(afterOld, await reconcileTenant(db, tenant.id)).some(
        (x) => x.table === "referenced_user_access",
      ),
    );
    await db.user.update({ where: { id: actor.id }, data: { status: "ACTIVE" } });
    const foreignContact = await db.contact.create({
      data: {
        tenantId: foreign.id,
        name: "Foreign",
        phone: "5511888888888",
        normalizedPhone: "5511888888888",
      },
    });
    await db.conversation.update({
      where: { id: conversation.id },
      data: { contactId: foreignContact.id },
    });
    assert.ok(
      (await reconcileTenant(db, tenant.id)).relationScopeCandidates.some(
        (x) => x.childTable === "conversations" && x.parentTable === "contacts",
      ),
    );
    await db.conversation.update({
      where: { id: conversation.id },
      data: { contactId: contact.id },
    });
    await fs.writeFile(resolve(root, key), "corrupted");
    assert.equal(
      (await manifestTenantFiles(db, tenant.id, { messages: root, tickets: root })).find(
        (x) => x.kind === "object",
      )!.state,
      "mismatch",
    );
    await fs.writeFile(resolve(root, key), body);
    await fs.unlink(resolve(root, key));
    assert.equal(
      (await manifestTenantFiles(db, tenant.id, { messages: root, tickets: root })).find(
        (x) => x.kind === "object",
      )!.state,
      "missing",
    );
    await fs.symlink("/etc/hostname", resolve(root, key));
    await assert.rejects(
      manifestTenantFiles(db, tenant.id, { messages: root, tickets: root }),
      /SYMLINK/,
    );
    await fs.unlink(resolve(root, key));
    await fs.writeFile(resolve(root, key), body);
    await db.message.update({
      where: { id: message.id },
      data: { mediaStorageKey: `tenants/${foreign.id}/messages/foreign` },
    });
    await assert.rejects(
      manifestTenantFiles(db, tenant.id, { messages: root, tickets: root }),
      /FOREIGN/,
    );
    await db.message.update({ where: { id: message.id }, data: { mediaStorageKey: key } });
    process.stdout.write(
      JSON.stringify({
        exactNminusOneArtifact: true,
        tenantTables: Object.keys(afterOld.tables).length,
        concurrentCounter: 8,
        exactCents: true,
        sharedUserAccessAndAvatar: true,
        historicalPlanVersions: true,
        bigIntPreserved: true,
        policyMarkersOutboxRetained: true,
        newFilesRetained: true,
        foreignRelationDetected: true,
        manifestSharedRootAndInline: true,
        negativeFiles: ["mismatch", "missing", "symlink", "foreign-prefix"],
        softwareRollbackWithoutDatabaseRestore: true,
      }) + "\n",
    );
  } finally {
    await old?.$disconnect();
    await db.$disconnect();
    await fs.rm(root, { recursive: true, force: true });
  }
}
void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
