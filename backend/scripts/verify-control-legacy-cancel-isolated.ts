import "reflect-metadata";
import { ConflictException } from "@nestjs/common";
function managedByControl(error: unknown) {
  if (!(error instanceof ConflictException)) return false;
  const response = error.getResponse();
  return (
    typeof response === "object" &&
    "code" in response &&
    response.code === "TENANT_MANAGED_BY_CONTROL"
  );
}
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "../src/generated/prisma";
import { PlatformService } from "../src/platform/platform.service";
import { ControlEntitlementsService } from "../src/control/control-entitlements.service";
import { CONTROL_FEATURE_KEYS, CONTROL_LIMIT_KEYS } from "../src/control/control-policy";
async function main() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  const db = new PrismaClient();
  try {
    const [target] = await db.$queryRaw<
      Array<{ marker: string }>
    >`SELECT current_setting('trixus.architecture_disposable',true) AS marker`;
    assert.equal(target.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    assert.match(target.marker, /^[a-f0-9]{48}$/);
    const suffix = randomUUID();
    const actor = await db.user.create({
      data: {
        email: `cancel-${suffix}@architecture.invalid`,
        name: "Fixture actor",
        passwordHash: "not-a-login",
        platformRole: "ADMIN",
      },
    });
    const tenant = await db.tenant.create({
      data: { name: "Migrated fixture", slug: "cancel-" + suffix },
    });
    const features = Object.fromEntries(
        CONTROL_FEATURE_KEYS.map((k) => [k, k !== "subscriptions"]),
      ),
      limits = Object.fromEntries(CONTROL_LIMIT_KEYS.map((k) => [k, 20]));
    const plan = await db.plan.create({
      data: { code: "CANCEL-" + suffix, name: "Fixture", features, limits },
    });
    const subscription = await db.tenantSubscription.create({
      data: {
        tenantId: tenant.id,
        planId: plan.id,
        status: "ACTIVE",
        featuresSnapshot: features,
        limitsSnapshot: limits,
        currentPeriodEnd: new Date(Date.now() + 600_000),
      },
    });
    const current = { userId: actor.id, surface: "platform", platformRole: "ADMIN" } as never;
    await new ControlEntitlementsService(db as never).importLegacy(tenant.id, current);
    // Only the complete legacy method is called. Unused external collaborators must never execute.
    const forbidden = new Proxy(
      {},
      {
        get() {
          throw new Error("Unexpected external collaborator");
        },
      },
    ) as never;
    const service = new PlatformService(
      db as never,
      forbidden,
      forbidden,
      forbidden,
      forbidden,
      forbidden,
      forbidden,
      forbidden,
      forbidden,
    );
    for (const flag of ["true", "false"]) {
      process.env.TRIXUS_CONTROL_ENTITLEMENTS_ENABLED = flag;
      await assert.rejects(
        service.cancelSubscription(subscription.id, { reason: "Must stay technical" }, current),
        managedByControl,
      );
      assert.equal(await db.tenant.count({ where: { id: tenant.id } }), 1);
      assert.equal(
        (await db.tenantSubscription.findUniqueOrThrow({ where: { id: subscription.id } })).status,
        "ACTIVE",
      );
    }
    console.log(
      JSON.stringify({
        result: "CONTROL_LEGACY_CANCEL_ISOLATED_PASSED",
        completeLegacyMethod: true,
        flags: ["true", "false"],
        tenantAndSourcePreserved: true,
        currentEnvironmentsChanged: false,
      }),
    );
  } finally {
    await db.$disconnect();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
