import { prepareDirectoryProfileProof } from "./verify-directory-profile-isolated";
import "reflect-metadata";
import assert from "node:assert/strict";
import { fork, type ChildProcess } from "node:child_process";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { once } from "node:events";
import { hash } from "bcryptjs";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { PrismaClient } from "../src/generated/prisma";
import { startServiceApplication } from "../src/service-composition/http-application";
import { IdentityModule } from "../src/service-composition/identity.module";
import { SubscriptionsModule } from "../src/subscriptions/subscriptions.module";
import { ControlModule } from "../src/control/control.module";
import { DirectoryModule } from "../src/service-composition/directory.module";
import { AuthService } from "../src/auth/auth.service";
import { TokenCodec } from "../src/auth/token-codec";
import { RealtimeAuthService } from "../src/realtime/realtime-auth.service";
import { ControlEntitlementsService } from "../src/control/control-entitlements.service";
import { CONTROL_FEATURE_KEYS, CONTROL_LIMIT_KEYS } from "../src/control/control-policy";
import { seedTenantRoles } from "../src/platform/tenant-role-seed";
import type { JwtPayload } from "../src/auth/auth.types";

type AuthProofResult = Record<string, unknown> & {
  accessToken: string;
  refreshToken: string;
  tenantSelectionToken: string;
  tenantSelectionRequired: boolean;
  tenants: unknown[];
  permissions: string[];
};
type RegistryProofResult = Record<string, unknown> & { id: string };
function jsonObject(value: unknown): Record<string, unknown> {
  assert.ok(value && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}
function portalCustomerId(value: unknown): unknown {
  return jsonObject(jsonObject(jsonObject(value).portalAccess).customer).id;
}
function assertDisposable() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
}
async function consumerProcess() {
  assertDisposable();
  for (const key of ["JWT_SECRET", "JWT_REFRESH_SECRET", "TRIXUS_JWT_PRIVATE_KEY"])
    assert.equal(process.env[key], undefined);
  const app = await startServiceApplication(
    process.argv[3] === "control"
      ? ControlModule
      : process.argv[3] === "directory"
        ? DirectoryModule
        : SubscriptionsModule,
    0,
    "verifier",
  );
  process.send?.({ url: await app.getUrl() });
  process.on("message", (message) => {
    if (message === "close") void app.close().then(() => process.disconnect());
  });
}
async function main() {
  assertDisposable();
  const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
  process.env.TRIXUS_JWT_ASYMMETRIC_ENABLED = "true";
  process.env.TRIXUS_AUTH_TOKEN_ROLE = "issuer";
  process.env.TRIXUS_JWT_PUBLIC_KEY = keys.publicKey
    .export({ type: "spki", format: "pem" })
    .toString();
  process.env.TRIXUS_JWT_PRIVATE_KEY = keys.privateKey
    .export({ type: "pkcs8", format: "pem" })
    .toString();
  delete process.env.JWT_SECRET;
  const db = new PrismaClient();
  const children: ChildProcess[] = [];
  let identity: Awaited<ReturnType<typeof startServiceApplication>> | undefined;
  const checks: string[] = [];
  const observations: Record<string, unknown> = {};
  let directoryProfileProof: Awaited<ReturnType<typeof prepareDirectoryProfileProof>> | undefined;
  try {
    const suffix = randomUUID(),
      password = "Architecture-Contexts-Only-2026",
      passwordHash = await hash(password, 10);
    const tenant = await db.tenant.create({
      data: { name: "Context tenant", slug: `context-${suffix}` },
    });
    const root = await db.tenant.create({
      data: { name: "Context root", slug: `context-root-${suffix}` },
    });
    process.env.TRIXUS_ROOT_TENANT_ID = root.id;
    // Completed onboarding is a synthetic fixture, never an automatic product action.
    await db.tenantOnboarding.create({
      data: { tenantId: root.id, status: "COMPLETED", completedAt: new Date() },
    });
    const user = await db.user.create({
      data: {
        email: `contexts-${suffix}@architecture.invalid`,
        name: "Context user",
        passwordHash,
      },
    });
    const actor = await db.user.create({
      data: {
        email: `actor-${suffix}@architecture.invalid`,
        name: "Context actor",
        passwordHash,
        platformRole: "ADMIN",
      },
    });
    const roles = await seedTenantRoles(db as never, tenant.id);
    await db.role.create({
      data: {
        tenantId: tenant.id,
        key: "customer_portal",
        name: "Portal do cliente",
        permissions: {
          create: [{ permissionId: "tickets.read" }, { permissionId: "tickets.create" }],
        },
      },
    });
    await seedTenantRoles(db as never, root.id);
    const membership = await db.tenantMembership.create({
      data: { tenantId: tenant.id, userId: user.id, roleId: roles.tenant_admin.id },
    });
    const rootRole = await db.role.create({
      data: {
        tenantId: root.id,
        key: "root_context_reader",
        name: "Root context reader",
        permissions: { create: { permissionId: "contacts.read" } },
      },
    });
    await db.tenantMembership.create({
      data: { tenantId: root.id, userId: actor.id, roleId: rootRole.id },
    });
    const control = new ControlEntitlementsService(db as never);
    for (const tenantId of [tenant.id, root.id])
      await control.save(
        tenantId,
        {
          expectedRevision: 0,
          mode: "legacy",
          features: Object.fromEntries(
            CONTROL_FEATURE_KEYS.map((key) => [key, tenantId === root.id || key !== "chat"]),
          ),
          limits: Object.fromEntries(CONTROL_LIMIT_KEYS.map((key) => [key, 50])),
          reason: "Disposable context proof",
        },
        { userId: actor.id, platformRole: "ADMIN" } as never,
      );
    const links = [];
    for (const index of [1, 2]) {
      const customer = await db.customer.create({
        data: { tenantId: tenant.id, name: `Customer ${index}` },
      });
      const branch = await db.customerBranch.create({
        data: {
          tenantId: tenant.id,
          customerId: customer.id,
          name: "Main",
          city: "Synthetic",
          state: "SP",
        },
      });
      const department = await db.customerDepartment.create({
        data: { tenantId: tenant.id, customerId: customer.id, name: "Service" },
      });
      const contact = await db.contact.create({
        data: {
          tenantId: tenant.id,
          customerId: customer.id,
          name: `Contact ${index}`,
          phone: `551199000000${index}`,
          normalizedPhone: `551199000000${index}`,
        },
      });
      const access = await db.customerPortalAccess.create({
        data: {
          tenantId: tenant.id,
          customerId: customer.id,
          contactId: contact.id,
          membershipId: membership.id,
          userId: user.id,
          login: user.email,
          accessProfile: "FULL_ACCESS",
          branchId: branch.id,
        },
      });
      links.push({ customer, branch, department, contact, access });
    }
    identity = await startServiceApplication(IdentityModule, 0);
    const identityUrl = await identity.getUrl();
    const config = identity.get(ConfigService),
      jwt = new JwtService(),
      codec = new TokenCodec(jwt, config),
      auth = identity.get(AuthService);
    const realtime = new RealtimeAuthService(jwt, config, db as never);
    async function post(path: string, body: unknown, token?: string, expected = 201) {
      const response = await fetch(identityUrl + path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      });
      const result = jsonObject(await response.json());
      assert.equal(response.status, expected, `POST ${path}: ${JSON.stringify(result)}`);
      if (expected === 201) {
        if (path === "/api/auth/portal/login") {
          assert.equal(typeof result.tenantSelectionToken, "string");
          assert.ok(Array.isArray(result.tenants));
        } else {
          assert.equal(typeof result.accessToken, "string");
          if (path !== "/api/auth/refresh") assert.equal(typeof result.refreshToken, "string");
        }
        if (path === "/api/platform/operational-context")
          assert.ok(Array.isArray(result.permissions));
      }
      return result as AuthProofResult;
    }
    async function get(url: string, token: string, expected: number) {
      const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      const result = await response.json();
      assert.equal(
        response.status,
        expected,
        `GET ${new URL(url).pathname}: ${JSON.stringify(result)}`,
      );
      return result;
    }
    async function consumer(domain: string) {
      const env: NodeJS.ProcessEnv = { ...process.env, TRIXUS_AUTH_TOKEN_ROLE: "verifier" };
      delete env.JWT_SECRET;
      delete env.JWT_REFRESH_SECRET;
      delete env.TRIXUS_JWT_PRIVATE_KEY;
      if (domain === "directory" && directoryProfileProof)
        env.DATABASE_URL = directoryProfileProof.databaseUrl;
      const worker = fork(__filename, ["consumer", domain], {
        env,
        stdio: ["ignore", "inherit", "inherit", "ipc"],
      });
      children.push(worker);
      const message = await new Promise<{ url: string }>((resolve, reject) => {
        worker.once("message", (value) => resolve(value as { url: string }));
        worker.once("error", reject);
        worker.once("exit", (code) => reject(new Error(`Consumer failed: ${code}`)));
      });
      return message.url;
    }
    if (process.env.TRIXUS_ARCHITECTURE_DIRECTORY_GRANTS_PROOF === "true") {
      const wrongUrl = new URL(process.env.DATABASE_URL!);
      wrongUrl.pathname = "/postgres";
      const wrongClient = new PrismaClient({ datasourceUrl: wrongUrl.toString() });
      try {
        await assert.rejects(prepareDirectoryProfileProof(wrongClient));
      } finally {
        await wrongClient.$disconnect();
      }
      directoryProfileProof = await prepareDirectoryProfileProof(db);
    }
    const controlUrl = await consumer("control"),
      subscriptionsUrl = await consumer("subscriptions"),
      directoryUrl = await consumer("directory");
    const effective = controlUrl + "/api/tenant/entitlements",
      products = subscriptionsUrl + "/api/subscriptions/products",
      me = identityUrl + "/api/auth/me";
    const internal = await post("/api/auth/tenant/login", { email: user.email, password });
    const customersEndpoint = directoryUrl + "/api/crm/customers";
    await get(customersEndpoint, internal.accessToken, 200);
    assert.equal(
      (
        await fetch(directoryUrl + "/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        })
      ).status,
      404,
    );
    assert.equal((await fetch(directoryUrl + "/api/messaging/connections")).status, 404);
    assert.equal((await fetch(directoryUrl + "/api/health/live")).status, 200);
    async function directoryMutation(
      path: string,
      method: string,
      body: unknown,
      expected: number,
    ) {
      const response = await fetch(directoryUrl + path, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${internal.accessToken}`,
        },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      assert.equal(
        response.status,
        expected,
        `Directory ${method} ${path}: ${JSON.stringify(data)}`,
      );
      if (response.ok) assert.equal(typeof jsonObject(data).id, "string");
      return data as RegistryProofResult;
    }
    await db.$executeRaw`INSERT INTO "tenant_registration_case_settings" ("tenantId", contact_companies, contact_departments) VALUES (${tenant.id}, true, true) ON CONFLICT ("tenantId") DO UPDATE SET contact_companies = true, contact_departments = true`;
    const country = await db.country.upsert({
      where: { code: "ZZ" },
      update: {},
      create: { code: "ZZ", name: "Synthetic country" },
    });
    const division = await db.administrativeDivision.upsert({
      where: { countryId_code: { countryId: country.id, code: "SP" } },
      update: {},
      create: { countryId: country.id, code: "SP", name: "Synthetic division" },
    });
    const city = await db.city.create({
      data: {
        countryId: country.id,
        divisionId: division.id,
        name: "Synthetic city",
        normalizedName: "synthetic city",
        dedupeKey: `profile-${suffix}`,
      },
    });
    const registered = await directoryMutation(
      "/api/crm/customers",
      "POST",
      { name: "Registry proof", email: "REGISTRY@EXAMPLE.INVALID", cityId: city.id },
      201,
    );
    await directoryMutation(
      "/api/crm/customers",
      "POST",
      { name: "Invalid", unexpectedOwner: root.id },
      400,
    );
    await directoryMutation(
      "/api/crm/customers",
      "POST",
      { name: "Invalid email", email: "invalid" },
      400,
    );
    assert.equal(registered.email, "registry@example.invalid");
    assert.equal(registered.nome, "REGISTRY PROOF");
    assert.equal(registered.tenantId, tenant.id);
    const registeredPath = `/api/crm/customers/${registered.id}`;
    assert.equal(registered.cityId, city.id);
    assert.equal(registered.country, country.name);
    await get(directoryUrl + registeredPath, internal.accessToken, 200);
    const patchedCustomer = await directoryMutation(
      registeredPath,
      "PATCH",
      { notes: "Updated proof" },
      200,
    );
    assert.equal(patchedCustomer.notas, "Updated proof");
    const branch = await directoryMutation(
      registeredPath + "/branches",
      "POST",
      { name: "Main", city: "Synthetic", state: "sp" },
      201,
    );
    assert.equal(branch.state, "SP");
    await get(directoryUrl + registeredPath + "/branches", internal.accessToken, 200);
    await directoryMutation(
      registeredPath + `/branches/${branch.id}`,
      "PATCH",
      { name: "Main", city: "Synthetic updated", state: "sp" },
      200,
    );
    await directoryMutation(registeredPath + `/branches/${branch.id}`, "DELETE", {}, 200);
    const restored = await directoryMutation(
      registeredPath + "/branches",
      "POST",
      { name: "Main", city: "Synthetic", state: "sp" },
      201,
    );
    assert.equal(restored.id, branch.id);
    assert.equal(restored.archivedAt, null);
    const department = await directoryMutation(
      registeredPath + "/departments",
      "POST",
      { name: "Support" },
      201,
    );
    assert.equal(department.name, "SUPPORT");
    await get(directoryUrl + registeredPath + "/departments", internal.accessToken, 200);
    const assigned = await db.contact.create({
      data: {
        tenantId: tenant.id,
        customerId: registered.id,
        customerDepartmentId: department.id,
        name: "Assigned fixture",
        phone: "5511998880000",
        normalizedPhone: "5511998880000",
      },
    });
    await directoryMutation(
      registeredPath + `/departments/${department.id}`,
      "PATCH",
      { name: "Support", managerContactId: assigned.id },
      200,
    );
    await directoryMutation(registeredPath + `/departments/${department.id}`, "DELETE", {}, 200);
    assert.equal(
      (await db.contact.findUniqueOrThrow({ where: { id: assigned.id } })).customerDepartmentId,
      null,
    );
    await db.$executeRaw`CREATE OR REPLACE FUNCTION architecture_registry_rollback() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."archivedAt" IS NOT NULL THEN RAISE EXCEPTION 'synthetic registry rollback proof'; END IF; RETURN NEW; END $$`;
    try {
      await db.$executeRaw`CREATE TRIGGER architecture_registry_rollback BEFORE UPDATE ON "customers" FOR EACH ROW EXECUTE FUNCTION architecture_registry_rollback()`;
      await directoryMutation(registeredPath, "DELETE", {}, 500);
      assert.equal(
        (await db.contact.findUniqueOrThrow({ where: { id: assigned.id } })).customerId,
        registered.id,
      );
      assert.equal(
        (await db.customer.findUniqueOrThrow({ where: { id: registered.id } })).archivedAt,
        null,
      );
    } finally {
      await db.$executeRaw`DROP TRIGGER IF EXISTS architecture_registry_rollback ON "customers"`;
      await db.$executeRaw`DROP FUNCTION IF EXISTS architecture_registry_rollback()`;
    }
    await directoryMutation(registeredPath, "DELETE", {}, 200);
    assert.equal(
      (await db.contact.findUniqueOrThrow({ where: { id: assigned.id } })).customerId,
      null,
    );
    await get(directoryUrl + registeredPath, internal.accessToken, 404);
    const foreign = await db.customer.create({
      data: { tenantId: root.id, name: "Foreign customer" },
    });
    await get(directoryUrl + `/api/crm/customers/${foreign.id}`, internal.accessToken, 404);
    const legacyTenant = await db.tenant.create({
      data: { name: "Legacy profile proof", slug: `legacy-profile-${suffix}` },
    });
    const legacyRoles = await seedTenantRoles(db as never, legacyTenant.id);
    const legacyUser = await db.user.create({
      data: {
        email: `legacy-profile-${suffix}@architecture.invalid`,
        name: "Legacy profile",
        passwordHash,
      },
    });
    await db.tenantMembership.create({
      data: {
        tenantId: legacyTenant.id,
        userId: legacyUser.id,
        roleId: legacyRoles.tenant_admin.id,
      },
    });
    await db.tenantOnboarding.create({ data: { tenantId: legacyTenant.id, status: "PENDING" } });
    const legacyPlan = await db.plan.create({
      data: {
        code: `LEGACY-PROFILE-${suffix}`,
        name: "Legacy fixture",
        features: { chat: false },
        limits: {},
      },
    });
    await db.tenantSubscription.create({
      data: {
        tenantId: legacyTenant.id,
        planId: legacyPlan.id,
        currentPeriodEnd: new Date(Date.now() + 600_000),
        featuresSnapshot: { chat: false },
        limitsSnapshot: {},
      },
    });
    const legacyLogin = await post("/api/auth/tenant/login", { email: legacyUser.email, password });
    await get(customersEndpoint, legacyLogin.accessToken, 200);
    checks.push(
      "Directory preserves legacy entitlement/onboarding fallback with Chat disabled under the restricted profile when selected",
    );
    checks.push(
      "public-only Directory serves registry CRUD/restoration and atomic unlinking, denies foreign IDs; no login/messaging routes or workers imported",
    );

    const beforeSessions = await db.authSession.count({ where: { userId: user.id } });
    const selection = await post("/api/auth/portal/login", { login: user.email, password });
    assert.equal(selection.tenantSelectionRequired, true);
    assert.equal(selection.tenants.length, 2);
    assert.equal(await db.authSession.count({ where: { userId: user.id } }), beforeSessions);
    await post(
      "/api/auth/tenant/select",
      {
        selectionToken: selection.tenantSelectionToken,
        selectionId: `portal:${links[0].access.id}`,
      },
      undefined,
      403,
    );
    const portalSessions = [];
    for (const link of links) {
      const login = await post("/api/auth/portal/select", {
        selectionToken: selection.tenantSelectionToken,
        selectionId: `portal:${link.access.id}`,
      });
      const payload = await codec.verify(login.accessToken, "JWT_SECRET");
      assert.equal(payload.portalAccessId, link.access.id);
      assert.equal(payload.roleKey, "customer_portal");
      const session = await db.authSession.findUniqueOrThrow({ where: { id: payload.sid } });
      assert.equal(session.portalAccessId, link.access.id);
      assert.equal(session.membershipId, membership.id);
      assert.equal(portalCustomerId(await get(me, login.accessToken, 200)), link.customer.id);
      await get(effective, login.accessToken, 200);
      await get(products, login.accessToken, 403);
      await get(customersEndpoint, login.accessToken, 403);
      const refresh = await post("/api/auth/refresh", { refreshToken: login.refreshToken });
      assert.equal(
        (await codec.verify(refresh.accessToken, "JWT_SECRET")).portalAccessId,
        link.access.id,
      );
      portalSessions.push(login);
    }
    const preserved = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    assert.equal(preserved.passwordHash, passwordHash);
    assert.equal(preserved.name, user.name);
    assert.equal(preserved.status, "ACTIVE");
    assert.equal(
      (await db.tenantMembership.findUniqueOrThrow({ where: { id: membership.id } })).roleId,
      roles.tenant_admin.id,
    );
    checks.push(
      "portal selection creates no session before explicit destination; same identity retains two customer links and internal membership",
    );
    // A correctly signed token still cannot substitute the persisted portal binding.
    const p = await codec.verify(portalSessions[0].accessToken, "JWT_SECRET");
    const {
      exp: _exp,
      iss: _iss,
      iat: _iat,
      ...base
    } = p as JwtPayload & { iss?: string; iat?: number };
    const substituted = await codec.sign(
      { ...base, portalAccessId: links[1].access.id },
      "JWT_SECRET",
      "15m",
    );
    await get(me, substituted, 401);
    await get(effective, substituted, 401);
    await db.customerPortalAccess.update({
      where: { id: links[0].access.id },
      data: { active: false, revokedAt: new Date() },
    });
    await get(me, portalSessions[0].accessToken, 401);
    await get(effective, portalSessions[0].accessToken, 401);
    await post(
      "/api/auth/refresh",
      { refreshToken: portalSessions[0].refreshToken },
      undefined,
      401,
    );
    await post(
      "/api/auth/portal/select",
      {
        selectionToken: selection.tenantSelectionToken,
        selectionId: `portal:${links[0].access.id}`,
      },
      undefined,
      403,
    );
    await get(me, portalSessions[1].accessToken, 200);
    await get(me, internal.accessToken, 200);
    await get(products, internal.accessToken, 200);
    checks.push(
      "revoking link A denies access/refresh/stale selection without affecting B or internal access; signed binding substitution denied",
    );
    for (const profile of ["MANAGER", "COLLABORATOR"] as const) {
      await db.customerPortalAccess.update({
        where: { id: links[1].access.id },
        data: { accessProfile: profile, departmentId: links[1].department.id },
      });
      await get(me, portalSessions[1].accessToken, 200);
      await db.customerDepartment.update({
        where: { id: links[1].department.id },
        data: { active: false },
      });
      await get(me, portalSessions[1].accessToken, 401);
      await get(effective, portalSessions[1].accessToken, 401);
      await db.customerDepartment.update({
        where: { id: links[1].department.id },
        data: { active: true },
      });
    }
    await db.customerPortalAccess.update({
      where: { id: links[1].access.id },
      data: { accessProfile: "FULL_ACCESS", departmentId: null },
    });
    await db.customerBranch.update({
      where: { id: links[1].branch.id },
      data: { status: "INACTIVE" },
    });
    await get(me, portalSessions[1].accessToken, 401);
    await get(effective, portalSessions[1].accessToken, 401);
    await db.customerBranch.update({
      where: { id: links[1].branch.id },
      data: { status: "ACTIVE" },
    });
    checks.push(
      "portal branch and Manager/Collaborator department remain active-access requirements under RSA",
    );
    const central = await post("/api/auth/platform/login", { email: actor.email, password });
    const derived = await post("/api/platform/operational-context", {}, central.accessToken);
    const childPayload = await codec.verify(derived.accessToken, "JWT_SECRET");
    assert.equal(childPayload.roleKey, rootRole.key);
    assert.equal(childPayload.tenantId, root.id);
    assert.ok(childPayload.parentSessionId);
    assert.deepEqual(derived.permissions, ["contacts.read"]);
    const childSession = await db.authSession.findUniqueOrThrow({
      where: { id: childPayload.sid },
    });
    const parent = await db.authSession.findUniqueOrThrow({
      where: { id: childPayload.parentSessionId },
    });
    assert.equal(childSession.expiresAt.getTime(), parent.expiresAt.getTime());
    await get(effective, derived.accessToken, 200);
    await get(customersEndpoint, derived.accessToken, 200);
    await realtime.authenticate(derived.accessToken);
    await get(products, derived.accessToken, 403);
    await post("/api/platform/operational-context", {}, derived.accessToken, 403);
    await db.authSession.update({ where: { id: parent.id }, data: { revokedAt: new Date() } });
    await get(me, derived.accessToken, 401);
    await get(effective, derived.accessToken, 401);
    observations.revokedRootParentRealtimeAccepted = await realtime
      .authenticate(derived.accessToken)
      .then(
        () => true,
        () => false,
      );
    await post("/api/auth/refresh", { refreshToken: derived.refreshToken }, undefined, 401);
    checks.push(
      "root context retains own limited role and parent expiry; revoking parent denies derived access and refresh in a public-only consumer",
    );
    const impersonation = await db.impersonationSession.create({
      data: {
        actorUserId: actor.id,
        tenantId: tenant.id,
        impersonatedMembershipId: membership.id,
        reason: "Disposable context proof",
        expiresAt: new Date(Date.now() + 600_000),
      },
    });
    // Admission/start HTTP is outside this fixture: use the actual token issuance service.
    const impersonated = await auth.issueImpersonationTokens({
      actorPlatformUserId: actor.id,
      impersonationSessionId: impersonation.id,
      membershipId: membership.id,
    });
    await get(me, impersonated.accessToken, 200);
    await get(products, impersonated.accessToken, 200);
    await realtime.authenticate(impersonated.accessToken);
    await db.impersonationSession.update({
      where: { id: impersonation.id },
      data: { status: "STOPPED", stoppedAt: new Date() },
    });
    await get(me, impersonated.accessToken, 401);
    await get(products, impersonated.accessToken, 401);
    await get(customersEndpoint, impersonated.accessToken, 401);
    await post("/api/auth/refresh", { refreshToken: impersonated.refreshToken }, undefined, 401);
    await assert.rejects(realtime.authenticate(impersonated.accessToken));
    await get(me, internal.accessToken, 200);
    await get(me, portalSessions[1].accessToken, 200);
    // Audit observation: endpoints protected only by JwtAuthGuard need their own review.
    observations.stoppedImpersonationEntitlementsStatus = (
      await fetch(effective, { headers: { Authorization: `Bearer ${impersonated.accessToken}` } })
    ).status;
    checks.push(
      "stopped impersonation denies profile, permission-protected business, refresh and realtime while normal contexts survive",
    );
    await directoryMutation(`/api/crm/customers/${links[1].customer.id}`, "DELETE", {}, 200);
    await get(me, portalSessions[1].accessToken, 401);
    await get(effective, portalSessions[1].accessToken, 401);
    await get(me, internal.accessToken, 200);
    checks.push(
      "archiving a customer through Directory immediately blocks its portal link while preserving internal identity access",
    );
    if (directoryProfileProof)
      observations.directoryDatabaseProfile = await directoryProfileProof.verify();
    process.stdout.write(
      JSON.stringify({
        result: "IDENTITY_CONTEXTS_AND_DIRECTORY_CHECKS_PASSED_WITH_FINDING",
        overallSecurityApproved: false,
        checks,
        observations,
        limitations: [
          "impersonation admission/start HTTP not exercised",
          "ticket visibility/interaction matrix remains separate",
          "no key rotation/cutover performed",
        ],
        externalMessagesSent: false,
      }) + "\n",
    );
  } finally {
    for (const worker of children)
      if (worker.connected) {
        const ended = once(worker, "exit");
        worker.send("close");
        await ended;
      }
    await directoryProfileProof?.close();
    await identity?.close();
    await db.$disconnect();
  }
}
void (process.argv[2] === "consumer" ? consumerProcess() : main()).catch((error) => {
  process.stderr.write(
    `IDENTITY_CONTEXTS_ISOLATED_PROOF_FAILED: ${error instanceof Error ? error.message : "unknown"}\n`,
  );
  process.exitCode = 1;
});
