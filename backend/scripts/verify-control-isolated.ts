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
import { hash } from "bcryptjs";
import { PrismaClient } from "../src/generated/prisma";
import {
  CONTROL_FEATURE_KEYS,
  CONTROL_LIMIT_KEYS,
  CONTROL_POLICY_PREFIX,
  readControlPolicy,
} from "../src/control/control-policy";
import { ControlEntitlementsService } from "../src/control/control-entitlements.service";
import { PlanEntitlementService } from "../src/platform/plan-entitlement.service";
import { seedTenantRoles } from "../src/platform/tenant-role-seed";
import { createServiceApplication } from "../src/service-composition/http-application";
import { ControlModule } from "../src/control/control.module";
import { assertLegacyControlAuthority } from "../src/control/legacy-control-boundary";
import { SubscriptionsModule } from "../src/subscriptions/subscriptions.module";
import { IdentityModule } from "../src/service-composition/identity.module";

async function main() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  assert.equal(process.env.TRIXUS_CONTROL_ENTITLEMENTS_ENABLED, "true");
  const db = new PrismaClient();
  let identity: Awaited<ReturnType<typeof createServiceApplication>> | undefined;
  let control: Awaited<ReturnType<typeof createServiceApplication>> | undefined;
  let subscriptions: Awaited<ReturnType<typeof createServiceApplication>> | undefined;
  const checks: string[] = [];
  try {
    await db.$connect();
    const suffix = randomUUID();
    const tenantA = await db.tenant.create({
      data: { name: "Architecture A", slug: "architecture-a-" + suffix },
    });
    const tenantB = await db.tenant.create({
      data: { name: "Architecture B", slug: "architecture-b-" + suffix },
    });
    const password = "Architecture-Proof-Only-2026";
    const passwordHash = await hash(password, 12);
    const actor = await db.user.create({
      data: {
        email: "control-" + suffix + "@architecture.invalid",
        name: "Control proof",
        passwordHash,
        platformRole: "ADMIN",
      },
    });
    const user = await db.user.create({
      data: {
        email: "user-" + suffix + "@architecture.invalid",
        name: "Tenant proof",
        passwordHash,
      },
    });
    const rolesA = await seedTenantRoles(db as never, tenantA.id);
    const rolesB = await seedTenantRoles(db as never, tenantB.id);
    await db.tenantMembership.create({
      data: { tenantId: tenantA.id, userId: user.id, roleId: rolesA.tenant_admin.id },
    });
    await db.tenantMembership.create({
      data: { tenantId: tenantB.id, userId: user.id, roleId: rolesB.tenant_admin.id },
    });
    const features = Object.fromEntries(CONTROL_FEATURE_KEYS.map((key) => [key, key !== "chat"]));
    const limits = Object.fromEntries(CONTROL_LIMIT_KEYS.map((key) => [key, 20]));
    const service = new ControlEntitlementsService(db as never);
    const current = { userId: actor.id, platformRole: "ADMIN" } as never;
    await service.save(
      tenantA.id,
      {
        expectedRevision: 0,
        mode: "legacy",
        features,
        limits,
        reason: "Disposable independent policy proof",
      },
      current,
    );
    await service.save(
      tenantB.id,
      {
        expectedRevision: 0,
        mode: "legacy",
        features,
        limits,
        reason: "Disposable independent policy proof",
      },
      current,
    );
    assert.equal(
      await db.tenantSubscription.count({ where: { tenantId: { in: [tenantA.id, tenantB.id] } } }),
      0,
    );
    assert.equal(
      (await new PlanEntitlementService(db as never).getEntitlements(tenantA.id)).features.chat,
      false,
    );
    checks.push("tenant without subscription has independent controlled rights");
    await assert.rejects(
      db.$transaction((tx) => assertLegacyControlAuthority(tx, tenantA.id)),
      managedByControl,
    );
    checks.push("legacy lifecycle cannot regain control of a migrated tenant");
    process.env.TRIXUS_CONTROL_ENTITLEMENTS_ENABLED = "false";
    assert.equal((await readControlPolicy(db, tenantA.id))?.revision, 1);
    await assert.rejects(
      db.$transaction((tx) => assertLegacyControlAuthority(tx, tenantA.id)),
      managedByControl,
    );
    process.env.TRIXUS_CONTROL_ENTITLEMENTS_ENABLED = "true";
    checks.push("persisted authority and legacy boundary survive a disabled activation flag");
    const concurrent = await Promise.allSettled(
      [21, 22].map((value) =>
        service.save(
          tenantA.id,
          {
            expectedRevision: 1,
            mode: "legacy",
            features,
            limits: { ...limits, maxContacts: value },
            reason: "Concurrent policy proof",
          },
          current,
        ),
      ),
    );
    assert.equal(concurrent.filter((row) => row.status === "fulfilled").length, 1);
    assert.equal((await readControlPolicy(db, tenantA.id))!.revision, 2);
    checks.push("concurrent update accepts exactly one expected revision");
    await assert.rejects(
      service.save(
        tenantA.id,
        {
          expectedRevision: 2,
          mode: "legacy",
          features,
          limits,
          reason: "Forced missing audit actor",
        },
        { userId: randomUUID(), platformRole: "ADMIN" } as never,
      ),
    );
    assert.equal((await readControlPolicy(db, tenantA.id))!.revision, 2);
    checks.push("audit failure rolls policy and migration marker back atomically");

    identity = await createServiceApplication(IdentityModule);
    control = await createServiceApplication(ControlModule);
    await identity.listen(0, "127.0.0.1");
    await control.listen(0, "127.0.0.1");
    const identityUrl = await identity.getUrl();
    const controlUrl = await control.getUrl();
    async function post<T>(path: string, body: unknown) {
      const response = await fetch(identityUrl + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      return { response, body: (await response.json()) as T };
    }
    const admin = await post<{ accessToken: string }>("/api/auth/login", {
      email: actor.email,
      password,
    });
    assert.equal(admin.response.status, 201);
    assert.equal(typeof admin.body.accessToken, "string");
    const selection = await post<{
      tenantSelectionRequired: boolean;
      tenantSelectionToken: string;
    }>("/api/auth/tenant/login", { email: user.email, password });
    assert.equal(selection.response.status, 201);
    assert.equal(selection.body.tenantSelectionRequired, true);
    assert.equal(typeof selection.body.tenantSelectionToken, "string");
    const selected = await post<{ accessToken: string }>("/api/auth/tenant/select", {
      selectionToken: selection.body.tenantSelectionToken,
      tenantId: tenantA.id,
    });
    assert.equal(selected.response.status, 201);
    assert.equal(typeof selected.body.accessToken, "string");
    checks.push("existing email/password login preserves multiple-destination selection");
    subscriptions = await createServiceApplication(SubscriptionsModule);
    await subscriptions.listen(0, "127.0.0.1");
    const subscriptionsUrl = await subscriptions.getUrl();
    const subHeaders = {
      Authorization: "Bearer " + selected.body.accessToken,
      "Content-Type": "application/json",
    };
    assert.equal(
      (await fetch(subscriptionsUrl + "/api/subscriptions/products", { headers: subHeaders }))
        .status,
      200,
    );
    const createdProduct = await fetch(subscriptionsUrl + "/api/subscriptions/products", {
      method: "POST",
      headers: subHeaders,
      body: JSON.stringify({
        code: "HTTP-PROOF",
        name: "HTTP proof",
        description: "Disposable HTTP proof",
        items: [],
      }),
    });
    assert.equal(createdProduct.status, 201);
    assert.equal(
      (
        await fetch(subscriptionsUrl + "/api/subscriptions/products", {
          headers: { Authorization: "Bearer " + admin.body.accessToken },
        })
      ).status,
      403,
    );
    const readOnlyRole = await db.role.create({
      data: {
        tenantId: tenantA.id,
        key: "commercial_reader",
        name: "Commercial reader",
        permissions: { create: { permissionId: "subscriptions.products.read" } },
      },
    });
    await db.tenantMembership.updateMany({
      where: { tenantId: tenantA.id, userId: user.id },
      data: { roleId: readOnlyRole.id },
    });
    assert.equal(
      (await fetch(subscriptionsUrl + "/api/subscriptions/products", { headers: subHeaders }))
        .status,
      200,
    );
    assert.equal(
      (
        await fetch(subscriptionsUrl + "/api/subscriptions/products", {
          method: "POST",
          headers: subHeaders,
          body: JSON.stringify({
            code: "DENIED",
            name: "Denied",
            description: "Denied",
            items: [],
          }),
        })
      ).status,
      403,
    );
    checks.push(
      "commercial HTTP accepts tenant rights, rejects global context and revalidates changed role without relogin",
    );
    const endpoint = controlUrl + "/api/platform/control/tenants/" + tenantA.id + "/entitlements";
    assert.equal(
      (await fetch(endpoint, { headers: { Authorization: "Bearer " + admin.body.accessToken } }))
        .status,
      200,
    );
    assert.equal(
      (await fetch(endpoint, { headers: { Authorization: "Bearer " + selected.body.accessToken } }))
        .status,
      403,
    );
    const effective = await fetch(controlUrl + "/api/tenant/entitlements", {
      headers: { Authorization: "Bearer " + selected.body.accessToken },
    });
    assert.equal(effective.status, 200);
    assert.equal(((await effective.json()) as { tenantId: string }).tenantId, tenantA.id);
    checks.push("control authority is distinct from a tenant administrator across services");
    await db.authSession.updateMany({
      where: { userId: actor.id },
      data: { revokedAt: new Date() },
    });
    assert.equal(
      (await fetch(endpoint, { headers: { Authorization: "Bearer " + admin.body.accessToken } }))
        .status,
      401,
    );
    checks.push("session revocation is revalidated by the independent control service");
    await db.platformSetting.delete({ where: { key: CONTROL_POLICY_PREFIX + tenantB.id } });
    await assert.rejects(new PlanEntitlementService(db as never).getEntitlements(tenantB.id));
    checks.push("missing migrated policy fails closed without commercial fallback");
    process.stdout.write(
      JSON.stringify({
        result: "CONTROL_IDENTITY_ISOLATED_PROOF_PASSED",
        checks,
        database: "trixus_test_architecture",
        realExternalMessagesSent: false,
      }) + "\n",
    );
  } finally {
    await subscriptions?.close();
    await identity?.close();
    await control?.close();
    await db.$disconnect();
  }
}

void main().catch(() => {
  process.stderr.write("CONTROL_IDENTITY_ISOLATED_PROOF_FAILED\n");
  process.exitCode = 1;
});
