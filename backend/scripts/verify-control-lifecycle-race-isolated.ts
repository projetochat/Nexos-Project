import "reflect-metadata";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "../src/generated/prisma";
import { PlatformService } from "../src/platform/platform.service";
import { ControlTenantsService } from "../src/control/control-tenants.service";
import { ControlEntitlementsService } from "../src/control/control-entitlements.service";
import { lockControlLifecycle } from "../src/control/control-lifecycle-lock";
import { CONTROL_FEATURE_KEYS, CONTROL_LIMIT_KEYS } from "../src/control/control-policy";
import { ROOT_TENANT_REGISTRY_KEY } from "../src/control/control-root";
import { seedTenantRoles } from "../src/platform/tenant-role-seed";
async function main() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  assert.equal(process.env.TRIXUS_CONTROL_ENTITLEMENTS_ENABLED, "true");
  process.env.TRIXUS_ROOT_TENANT_ID = "";
  const db = new PrismaClient();
  try {
    const suffix = randomUUID();
    const actor = await db.user.create({
      data: {
        email: `race-${suffix}@architecture.invalid`,
        name: "Race actor",
        passwordHash: "synthetic-not-a-login-hash",
        platformRole: "ADMIN",
      },
    });
    const tenant = await db.tenant.create({
      data: { name: "Legacy lifecycle race", slug: "race-" + suffix, status: "ACTIVE" },
    });
    const roles = await seedTenantRoles(db as never, tenant.id);
    await db.tenantMembership.create({
      data: { tenantId: tenant.id, userId: actor.id, roleId: roles.tenant_admin.id },
    });
    const current = { userId: actor.id, platformRole: "ADMIN" } as never;
    const entitlements = new ControlEntitlementsService(db as never);
    const technical = new ControlTenantsService(db as never, entitlements);
    let markHeld!: () => void;
    const held = new Promise<void>((done) => {
      markHeld = done;
    });
    let release!: () => void;
    const commitGate = new Promise<void>((done) => {
      release = done;
    });
    let reachedLegacyLock!: () => void;
    const legacyLock = new Promise<void>((done) => {
      reachedLegacyLock = done;
    });
    const writer = db.$transaction(
      async (tx) => {
        await lockControlLifecycle(tx, tenant.id);
        await entitlements.saveInTransaction(
          tx,
          tenant.id,
          {
            expectedRevision: 0,
            mode: "legacy",
            features: Object.fromEntries(CONTROL_FEATURE_KEYS.map((key) => [key, false])),
            limits: Object.fromEntries(CONTROL_LIMIT_KEYS.map((key) => [key, 20])),
            reason: "Atomic root migration race fixture",
          },
          current,
        );
        // Eligibility (active tenant + actor membership) was prepared above. Emulate the registry write under its actual lock.
        await tx.platformSetting.upsert({
          where: { key: ROOT_TENANT_REGISTRY_KEY },
          create: {
            key: ROOT_TENANT_REGISTRY_KEY,
            value: { tenantId: tenant.id },
            updatedByUserId: actor.id,
          },
          update: { value: { tenantId: tenant.id }, updatedByUserId: actor.id },
        });
        markHeld();
        await commitGate;
      },
      { timeout: 15000 },
    );
    await Promise.race([
      held,
      writer.then(() => {
        throw new Error("Expected a held transaction");
      }),
    ]);
    const instrumented = new Proxy(db, {
      get(target, property) {
        if (property === "$transaction")
          return (work: (tx: unknown) => unknown) =>
            target.$transaction(async (tx) =>
              work(
                new Proxy(tx, {
                  get(client, key) {
                    const value = Reflect.get(client, key);
                    if (key === "$executeRaw")
                      return (...args: unknown[]) => {
                        reachedLegacyLock();
                        return value.apply(client, args);
                      };
                    return typeof value === "function" ? value.bind(client) : value;
                  },
                }),
              ),
            );
        const value = Reflect.get(target, property);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const legacy = new PlatformService(
      instrumented as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      undefined,
      undefined,
      technical,
    );
    const result = legacy
      .suspendTenant(tenant.id, { reason: "Concurrent legacy suspension" }, current)
      .then(
        (value) => ({ value, error: null }),
        (error) => ({ value: null, error }),
      );
    try {
      await Promise.race([
        legacyLock,
        result.then(() => {
          throw new Error("Legacy path did not reach the shared lock");
        }),
      ]);
    } finally {
      release();
    }
    await writer;
    const completed = await result;
    assert.equal(completed.error?.response?.code, "ROOT_TENANT_LIFECYCLE_PROTECTED");
    assert.equal(
      (await db.tenant.findUniqueOrThrow({ where: { id: tenant.id } })).status,
      "ACTIVE",
    );
    assert.equal(
      await db.platformAuditLog.count({
        where: { tenantId: tenant.id, action: "tenant.suspended" },
      }),
      0,
    );
    console.log(
      JSON.stringify({
        result: "CONTROL_LIFECYCLE_RACE_PROOF_PASSED",
        checks: [
          "legacy suspension waits on root/tenant lock before deciding authority",
          "committed migration/root registration is re-read",
          "root remains active and rejected suspension creates no audit success event",
        ],
      }),
    );
  } finally {
    await db.$disconnect();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
