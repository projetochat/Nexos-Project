import "reflect-metadata";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { hash, compare } from "bcryptjs";
import { PrismaClient, Prisma } from "../src/generated/prisma";
import { ControlTenantsService } from "../src/control/control-tenants.service";
import { ControlEntitlementsService } from "../src/control/control-entitlements.service";
import {
  CONTROL_FEATURE_KEYS,
  CONTROL_LIMIT_KEYS,
  readControlPolicy,
} from "../src/control/control-policy";
import { PlanEntitlementService } from "../src/platform/plan-entitlement.service";
import { createServiceApplication } from "../src/service-composition/http-application";
import { IdentityModule } from "../src/service-composition/identity.module";
import { ControlModule } from "../src/control/control.module";
import { SubscriptionsModule } from "../src/subscriptions/subscriptions.module";
import type { AuthenticatedUser } from "../src/auth/auth.types";
import type { CreateControlTenantDto } from "../src/control/control-tenants.dto";
async function main() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  assert.equal(process.env.TRIXUS_CONTROL_ENTITLEMENTS_ENABLED, "true");
  process.env.TRIXUS_ROOT_TENANT_ID = "";
  const db = new PrismaClient();
  const apps: Array<Awaited<ReturnType<typeof createServiceApplication>>> = [];
  const checks: string[] = [];
  try {
    const suffix = randomUUID();
    const password = "Architecture-Only-2026";
    const actor = await db.user.create({
      data: {
        email: `technical-${suffix}@architecture.invalid`,
        name: "Technical actor",
        passwordHash: await hash(password, 12),
        platformRole: "ADMIN",
      },
    });
    const current = {
      userId: actor.id,
      platformRole: "ADMIN",
      surface: "platform",
    } as AuthenticatedUser;
    const entitlements = new ControlEntitlementsService(db as never);
    const tenants = new ControlTenantsService(db as never, entitlements);
    const features = Object.fromEntries(
      CONTROL_FEATURE_KEYS.map((key) => [
        key,
        ["subscriptions", "tickets", "contacts", "storage"].includes(key),
      ]),
    );
    const limits = Object.fromEntries(CONTROL_LIMIT_KEYS.map((key) => [key, 20]));
    const dto = (key: string): CreateControlTenantDto => ({
      name: "Technical proof " + key,
      slug: "technical-" + key + "-" + suffix,
      initialStatus: "ACTIVE",
      timezone: "America/Sao_Paulo",
      locale: "pt-BR",
      admin: {
        email: `${key}-${suffix}@architecture.invalid`,
        name: "Initial administrator",
        password,
      },
      entitlements: {
        expectedRevision: 0,
        mode: "legacy",
        features,
        limits,
        reason: "Disposable technical provisioning proof",
      },
    });
    const a = await tenants.create(dto("a"), current);
    const b = await tenants.create(dto("b"), current);
    assert.equal(
      await db.tenantSubscription.count({
        where: { tenantId: { in: [a.tenant.id, b.tenant.id] } },
      }),
      0,
    );
    assert.equal((await readControlPolicy(db, a.tenant.id))!.revision, 1);
    const onboarding = await db.$queryRaw<Array<{ status: string }>>(
      Prisma.sql`SELECT status FROM tenant_onboarding_states WHERE "tenantId"=${a.tenant.id}`,
    );
    assert.equal(onboarding[0].status, "PENDING");
    checks.push(
      "tenant, admin, onboarding and policy created without commercial plan or subscription",
    );
    const orphan = await db.user.create({
      data: {
        email: `Orphan-${suffix}@architecture.invalid`,
        name: "Preserved identity",
        status: "DISABLED",
        passwordHash: await hash("Original-Only-Password", 12),
      },
    });
    const beforeCount = await db.tenant.count();
    for (const identity of [orphan, actor])
      await assert.rejects(
        tenants.create(
          { ...dto("existing"), admin: { ...dto("existing").admin, email: identity.email } },
          current,
        ),
      );
    const untouched = await db.user.findUniqueOrThrow({ where: { id: orphan.id } });
    assert.equal(untouched.name, orphan.name);
    assert.equal(untouched.passwordHash, orphan.passwordHash);
    assert.equal(untouched.status, orphan.status);
    assert.equal(await db.tenant.count(), beforeCount);
    const sharedEmail = `concurrent-${suffix}@architecture.invalid`;
    const concurrent = await Promise.allSettled(
      ["one", "two"].map((key) =>
        tenants.create(
          { ...dto(key), admin: { email: sharedEmail, name: key, password: password + key } },
          current,
        ),
      ),
    );
    assert.equal(concurrent.filter((result) => result.status === "fulfilled").length, 1);
    const concurrentUser = await db.user.findUniqueOrThrow({
      where: { email: sharedEmail },
      include: { memberships: true },
    });
    assert.equal(concurrentUser.memberships.length, 1);
    assert.equal(await compare(password + concurrentUser.name, concurrentUser.passwordHash), true);
    checks.push(
      "existing identities preserved and concurrent same-email provisioning creates exactly one membership",
    );
    const failInput = dto("rollback");
    const settingsBefore = await db.platformSetting.count();
    await assert.rejects(tenants.create(failInput, { ...current, userId: randomUUID() }));
    assert.equal(await db.tenant.findUnique({ where: { slug: failInput.slug } }), null);
    assert.equal(await db.user.findUnique({ where: { email: failInput.admin.email } }), null);
    assert.equal(await db.platformSetting.count(), settingsBefore);
    checks.push("audit FK failure rolls tenant, identity, roles, onboarding and policy back");
    for (const module of [IdentityModule, ControlModule, SubscriptionsModule]) {
      const app = await createServiceApplication(module);
      await app.listen(0, "127.0.0.1");
      apps.push(app);
    }
    const [identityUrl, controlUrl, commercialUrl] = await Promise.all(
      apps.map((app) => app.getUrl()),
    );
    async function post(
      base: string,
      path: string,
      body: unknown,
      token?: string,
      method = "POST",
    ) {
      const response = await fetch(base + path, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: JSON.stringify(body),
      });
      return {
        status: response.status,
        body: (await response.json()) as {
          accessToken: string;
          tenantSelectionRequired?: boolean;
          tenantSelectionToken: string;
        },
      };
    }
    const global = await post(identityUrl, "/api/auth/login", { email: actor.email, password });
    assert.equal(global.status, 201);
    const loginA = await post(identityUrl, "/api/auth/tenant/login", {
      email: dto("a").admin.email,
      password,
    });
    assert.equal(loginA.status, 201);
    assert.equal(typeof loginA.body.accessToken, "string");
    const loginB = await post(identityUrl, "/api/auth/tenant/login", {
      email: dto("b").admin.email,
      password,
    });
    assert.equal(loginB.status, 201);
    const otherRole = await db.role.findUniqueOrThrow({
      where: { tenantId_key: { tenantId: b.tenant.id, key: "tenant_admin" } },
    });
    const adminA = await db.tenantMembership.findUniqueOrThrow({ where: { id: a.membershipId } });
    await db.tenantMembership.create({
      data: { tenantId: b.tenant.id, userId: adminA.userId, roleId: otherRole.id },
    });
    const multiLogin = await post(identityUrl, "/api/auth/tenant/login", {
      email: dto("a").admin.email,
      password,
    });
    assert.equal(multiLogin.body.tenantSelectionRequired, true);
    const sameIdentityB = await post(identityUrl, "/api/auth/tenant/select", {
      selectionToken: multiLogin.body.tenantSelectionToken,
      tenantId: b.tenant.id,
    });
    assert.equal(sameIdentityB.status, 201);
    const authorization = (token: string) => ({ Authorization: "Bearer " + token });
    assert.equal(
      (
        await fetch(commercialUrl + "/api/subscriptions/products", {
          headers: authorization(loginA.body.accessToken),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(controlUrl + "/api/platform/control/tenants", {
          headers: authorization(loginA.body.accessToken),
        })
      ).status,
      403,
    );
    const httpInput = dto("http");
    const httpCreated = await post(
      controlUrl,
      "/api/platform/control/tenants",
      httpInput,
      global.body.accessToken,
    );
    assert.equal(httpCreated.status, 201);
    assert.equal("password" in httpCreated.body, false);
    const badBody = await post(
      controlUrl,
      "/api/platform/control/tenants",
      { ...dto("bad"), ownerTenantId: a.tenant.id },
      global.body.accessToken,
    );
    assert.equal(badBody.status, 400);
    const missingAdmin = await post(
      controlUrl,
      "/api/platform/control/tenants",
      { ...dto("missing"), admin: undefined },
      global.body.accessToken,
    );
    assert.equal(missingAdmin.status, 400);
    checks.push(
      "unchanged login works with pending Chat onboarding disabled; HTTP validates scope and nested provisioning input",
    );
    await assert.rejects(
      tenants.transition(
        a.tenant.id,
        {
          expectedStatus: "ACTIVE",
          status: "SUSPENDED",
          reason: "Synthetic failed audit",
          confirmSlug: a.tenant.slug,
        },
        { ...current, userId: randomUUID() },
      ),
    );
    assert.equal(
      (await db.tenant.findUniqueOrThrow({ where: { id: a.tenant.id } })).status,
      "ACTIVE",
    );
    const transitions = await Promise.allSettled(
      [1, 2].map(() =>
        tenants.transition(
          a.tenant.id,
          {
            expectedStatus: "ACTIVE",
            status: "SUSPENDED",
            reason: "Concurrent suspension proof",
            confirmSlug: a.tenant.slug,
          },
          current,
        ),
      ),
    );
    assert.equal(transitions.filter((result) => result.status === "fulfilled").length, 1);
    assert.ok(
      [401, 403].includes(
        (
          await fetch(commercialUrl + "/api/subscriptions/products", {
            headers: authorization(loginA.body.accessToken),
          })
        ).status,
      ),
    );
    assert.equal(
      (
        await fetch(commercialUrl + "/api/subscriptions/products", {
          headers: authorization(loginB.body.accessToken),
        })
      ).status,
      200,
    );
    await tenants.transition(
      a.tenant.id,
      {
        expectedStatus: "SUSPENDED",
        status: "ACTIVE",
        reason: "Synthetic reactivation",
        confirmSlug: a.tenant.slug,
      },
      current,
    );
    assert.equal(
      (
        await fetch(commercialUrl + "/api/subscriptions/products", {
          headers: authorization(loginA.body.accessToken),
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await fetch(commercialUrl + "/api/subscriptions/products", {
          headers: authorization(sameIdentityB.body.accessToken),
        })
      ).status,
      200,
    );
    checks.push(
      "status audit rollback and concurrent transition; suspension affects only target tenant and old sessions stay revoked after reactivation",
    );
    const rootDenied = await post(
      controlUrl,
      "/api/platform/root-tenant",
      { tenantId: b.tenant.id, confirmRootTenantId: b.tenant.id },
      global.body.accessToken,
      "PUT",
    );
    assert.equal(rootDenied.status, 403);
    const rootRole = await db.role.findUniqueOrThrow({
      where: { tenantId_key: { tenantId: b.tenant.id, key: "tenant_admin" } },
    });
    await db.tenantMembership.create({
      data: { tenantId: b.tenant.id, userId: actor.id, roleId: rootRole.id },
    });
    const rootSaved = await post(
      controlUrl,
      "/api/platform/root-tenant",
      { tenantId: b.tenant.id, confirmRootTenantId: b.tenant.id },
      global.body.accessToken,
      "PUT",
    );
    assert.equal(rootSaved.status, 200);
    await db.tenant.update({
      where: { id: b.tenant.id },
      data: { featureOverrides: { chat: false, subscriptions: false } },
    });
    const rootPolicy = await readControlPolicy(db, b.tenant.id);
    assert.equal(rootPolicy?.rootAvailability, true);
    assert.ok(Object.values(rootPolicy!.features).every(Boolean));
    assert.equal(rootPolicy?.sourcePolicy?.features.chat, false);
    assert.equal(
      (await new PlanEntitlementService(db as never).getEntitlements(b.tenant.id)).features.chat,
      true,
    );
    await assert.rejects(
      entitlements.save(b.tenant.id, { ...dto("b").entitlements, expectedRevision: 1 }, current),
    );
    await assert.rejects(
      tenants.transition(
        b.tenant.id,
        {
          expectedStatus: "ACTIVE",
          status: "SUSPENDED",
          reason: "Root must stay operational",
          confirmSlug: b.tenant.slug,
        },
        current,
      ),
    );
    await db.$executeRaw(
      Prisma.sql`UPDATE tenant_onboarding_states SET status='COMPLETED' WHERE "tenantId"=${b.tenant.id}`,
    );
    const caps = await fetch(controlUrl + "/api/platform/control/capabilities", {
      headers: authorization(loginB.body.accessToken),
    });
    assert.equal(caps.status, 403);
    checks.push(
      "explicit root membership required; root receives module availability without global authority and lifecycle remains protected",
    );
    console.log(
      JSON.stringify({
        result: "CONTROL_PROVISIONING_ISOLATED_PROOF_PASSED",
        checks,
        realExternalMessagesSent: false,
      }),
    );
  } finally {
    for (const app of apps.reverse()) await app.close();
    await db.$disconnect();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
