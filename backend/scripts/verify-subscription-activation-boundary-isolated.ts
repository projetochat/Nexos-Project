import "reflect-metadata";
import assert from "node:assert/strict";
import { PrismaClient } from "../src/generated/prisma";
import { PlatformService } from "../src/platform/platform.service";
import { processingProofDatabase } from "./processing-proof-profile";

async function main() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const target = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(target.hostname, "127.0.0.1");
  assert.equal(target.pathname, "/trixus_test_architecture");
  const admin = new PrismaClient();
  let runtime: PrismaClient | undefined;
  try {
    const url = await processingProofDatabase(admin, "control");
    const role = new URL(url).username;
    assert.match(role, /^trixus_control_admin_runtime_proof_[a-f0-9]+$/);
    runtime = new PrismaClient({ datasourceUrl: url });
    assert.equal(await admin.tenant.count(), 0);
    const actor = await admin.user.create({
      data: {
        email: "actor@activation-boundary.invalid",
        name: "Synthetic actor",
        passwordHash: "not-a-login-credential",
        platformRole: "ADMIN",
      },
    });
    const plan = await admin.plan.create({
      data: {
        code: "activation-boundary",
        name: "Synthetic plan",
        status: "ACTIVE",
        features: {},
        limits: { maxUsers: 5, maxConnections: 1 },
      },
    });
    const root = await admin.tenant.create({
      data: { name: "Synthetic root", slug: "activation-boundary-root" },
    });
    await admin.platformSetting.create({
      data: { key: "root_tenant_registry", value: { tenantId: root.id } },
    });
    const customer = await admin.customer.create({
      data: {
        tenantId: root.id,
        name: "Synthetic activation",
        personType: "LEGAL",
        document: "12345678000190",
        city: "Goiânia",
        state: "GO",
      },
    });
    const client = await admin.customerCommercialProfile.create({
      data: {
        customerTenantId: root.id,
        customerId: customer.id,
        responsibleName: "Synthetic administrator",
        responsibleEmail: "administrator@activation-boundary.invalid",
        linkedByUserId: actor.id,
      },
    });
    const subscription = await admin.tenantSubscription.create({
      data: {
        planId: plan.id,
        clientId: client.id,
        customerTenantId: root.id,
        customerId: customer.id,
        status: "FINANCE_RELEASED",
        currentPeriodEnd: new Date(Date.now() + 86400000),
        limitsSnapshot: { maxUsers: 5, maxConnections: 1 },
        featuresSnapshot: {},
      },
    });
    await admin.invoice.create({
      data: {
        subscriptionId: subscription.id,
        number: "SYNTHETIC-BOUNDARY-1",
        released: true,
        dueAt: new Date(),
      },
    });
    let audits = 0;
    const service = new PlatformService(
      runtime as never,
      {
        record: async () => {
          audits++;
        },
      } as never,
      {} as never,
      { get: () => undefined } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const current = { userId: actor.id } as never;
    await admin.$executeRawUnsafe(
      `REVOKE INSERT (presentation_name) ON tenant_memberships FROM "${role}"`,
    );
    await assert.rejects(service.activateSubscription(subscription.id, current), (error: unknown) =>
      String((error as Error).message).includes("permission denied for table tenant_memberships"),
    );
    assert.equal(await admin.tenant.count(), 1);
    assert.equal(await admin.user.count(), 1);
    assert.equal(
      (await admin.tenantSubscription.findUniqueOrThrow({ where: { id: subscription.id } })).status,
      "FINANCE_RELEASED",
    );
    await admin.$executeRawUnsafe(
      `GRANT INSERT (presentation_name) ON tenant_memberships TO "${role}"`,
    );
    const activated = await service.activateSubscription(subscription.id, current);
    assert.equal(activated.status, "ACTIVE");
    assert.ok(activated.tenantId);
    assert.equal(audits, 1);
    const membership = await admin.tenantMembership.findFirstOrThrow({
      where: { tenantId: activated.tenantId },
    });
    assert.equal(membership.presentationName, "Synthetic administrator");
    assert.equal(
      (await admin.user.findUniqueOrThrow({ where: { id: membership.userId } })).platformRole,
      "USER",
    );
    assert.equal(
      await admin.subscriptionHistory.count({
        where: { subscriptionId: subscription.id, nextStatus: "ACTIVE" },
      }),
      1,
    );
    assert.equal(
      (await admin.invoice.findFirstOrThrow({ where: { subscriptionId: subscription.id } }))
        .tenantId,
      activated.tenantId,
    );
    for (const sql of [
      'SELECT "passwordHash" FROM users LIMIT 0',
      "UPDATE users SET \"passwordHash\"='x' WHERE false",
      "UPDATE tenant_memberships SET presentation_name=presentation_name WHERE false",
    ])
      await assert.rejects(runtime.$queryRawUnsafe(sql), (error: unknown) =>
        String((error as Error).message).includes("permission denied"),
      );
    await assert.rejects(
      service.activateSubscription(subscription.id, current),
      (error: unknown) => (error as { status?: number }).status === 409,
    );
    assert.equal(await admin.tenant.count(), 2);
    console.log(
      JSON.stringify({
        result: "SUBSCRIPTION_ACTIVATION_BOUNDARY_PASSED",
        restrictedRole: true,
        rollbackVerified: true,
        identityParticipant: true,
        financialLinksPreserved: true,
        duplicateRejected: true,
        credentialReadAndUpdateDenied: true,
        auditTransportStubbed: true,
        externalDeliveryTested: false,
      }),
    );
  } finally {
    await runtime?.$disconnect();
    await admin.$disconnect();
  }
}
main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
