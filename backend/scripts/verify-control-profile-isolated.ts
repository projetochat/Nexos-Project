import "reflect-metadata";
import assert from "node:assert/strict";
import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { JwtService } from "@nestjs/jwt";
import { Prisma, PrismaClient } from "../src/generated/prisma";
import { startServiceApplication } from "../src/service-composition/http-application";
import { ControlModule } from "../src/control/control.module";
import { ControlEntitlementsService } from "../src/control/control-entitlements.service";
import { ControlReconciliationService } from "../src/control/control-reconciliation.service";
import { CONTROL_FEATURE_KEYS, CONTROL_LIMIT_KEYS } from "../src/control/control-policy";
import { prepareControlProfileProof } from "./verify-control-profile-helper-isolated";

function assertFixture() {
  const target = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  assert.equal(target.hostname, "127.0.0.1");
  assert.equal(target.pathname, "/trixus_test_architecture");
}
async function consumerProcess() {
  assertFixture();
  assert.match(new URL(process.env.DATABASE_URL!).username, /^trixus_control_runtime_[a-f0-9]+$/);
  for (const key of ["JWT_SECRET", "JWT_REFRESH_SECRET", "TRIXUS_JWT_PRIVATE_KEY"])
    assert.equal(process.env[key], undefined);
  const app = await startServiceApplication(ControlModule, 0, "verifier");
  process.send?.({ url: await app.getUrl() });
  process.on("message", (value) => {
    if (value === "close") void app.close().then(() => process.disconnect());
  });
}

type Context = {
  tenantId: string;
  membershipId: string;
  roleId: string;
  roleKey: string;
  portalAccessId?: string;
  parentSessionId?: string;
};
async function main() {
  assertFixture();
  assert.equal(process.env.TRIXUS_CONTROL_ENTITLEMENTS_ENABLED, "true");
  process.env.TRIXUS_ROOT_TENANT_ID = "";
  const admin = new PrismaClient();
  let profile: Awaited<ReturnType<typeof prepareControlProfileProof>> | undefined;
  let child: ChildProcess | undefined;
  const checks: string[] = [];
  const shapes = new Set<string>();
  try {
    profile = await prepareControlProfileProof(admin);
    const runtime = profile.runtime;
    const suffix = randomUUID();
    const actor = await admin.user.create({
      data: {
        email: `control-${suffix}@architecture.invalid`,
        name: "Synthetic operator",
        passwordHash: "not-a-login-credential",
        platformRole: "ADMIN",
      },
    });
    const reader = await admin.user.create({
      data: {
        email: `reader-${suffix}@architecture.invalid`,
        name: "Synthetic reader",
        passwordHash: "not-a-login-credential",
        platformRole: "READONLY",
      },
    });
    const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const privateKey = keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const jwt = new JwtService();
    async function mint(user: { id: string; platformRole: string }, context?: Context) {
      const session = await admin.authSession.create({
        data: {
          userId: user.id,
          tenantId: context?.tenantId,
          membershipId: context?.membershipId,
          portalAccessId: context?.portalAccessId,
          parentSessionId: context?.parentSessionId,
          expiresAt: new Date(Date.now() + 600_000),
        },
      });
      const token = await jwt.signAsync(
        {
          sub: user.id,
          tenantId: context?.tenantId ?? "",
          membershipId: context?.membershipId ?? "",
          roleId: context?.roleId ?? "",
          roleKey: context?.roleKey ?? "platform_admin",
          platformRole: user.platformRole,
          surface: context ? "tenant" : "platform",
          aud: context ? "trixus-tenant" : "trixus-platform",
          typ: "access",
          sid: session.id,
          iatMs: Date.now(),
          ...(context?.portalAccessId ? { portalAccessId: context.portalAccessId } : {}),
          ...(context?.parentSessionId ? { parentSessionId: context.parentSessionId } : {}),
        },
        { privateKey, algorithm: "RS256", issuer: "trixus-identity", expiresIn: "10m" },
      );
      return { token, session };
    }
    const central = await mint(actor);
    // Deliberately stale/overstated claim; PlatformAuthGuard must use the stored READONLY role.
    const readonly = await mint({ ...reader, platformRole: "ADMIN" });
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      DATABASE_URL: profile.databaseUrl,
      TRIXUS_ROOT_TENANT_ID: "",
      TRIXUS_JWT_ASYMMETRIC_ENABLED: "true",
      TRIXUS_AUTH_TOKEN_ROLE: "verifier",
      TRIXUS_JWT_PUBLIC_KEY: keys.publicKey.export({ type: "spki", format: "pem" }).toString(),
    };
    for (const key of [
      "JWT_SECRET",
      "JWT_REFRESH_SECRET",
      "TRIXUS_JWT_PRIVATE_KEY",
      "TRIXUS_TEST_DATABASE_URL",
    ])
      delete env[key];
    child = fork(__filename, ["--consumer"], {
      env,
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
    const base = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Control consumer startup timeout")), 30_000);
      child!.once("message", (value) => {
        clearTimeout(timer);
        resolve((value as { url: string }).url);
      });
      child!.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error("Control consumer exited: " + code));
      });
      child!.once("error", reject);
    });
    async function request(
      method: string,
      path: string,
      body?: unknown,
      expected = method === "POST" ? 201 : 200,
      token = central.token,
    ) {
      const response = await fetch(base + "/api" + path, {
        method,
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const result = (await response.json()) as Record<string, unknown>;
      assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(result)}`);
      if (expected < 300 && path !== "/health/live")
        shapes.add(method + " " + path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ":id"));
      return result;
    }
    const features = Object.fromEntries(CONTROL_FEATURE_KEYS.map((key) => [key, key !== "chat"]));
    const limits = Object.fromEntries(CONTROL_LIMIT_KEYS.map((key) => [key, 20]));
    const policy = (revision: number) => ({
      expectedRevision: revision,
      mode: "legacy",
      features,
      limits,
      reason: "Synthetic Control proof",
    });
    const dto = (tag: string) => ({
      name: "Synthetic " + tag,
      slug: `control-${tag}-${suffix}`,
      initialStatus: "ACTIVE",
      timezone: "America/Sao_Paulo",
      locale: "pt-BR",
      admin: {
        email: `${tag}-${suffix}@architecture.invalid`,
        name: "Synthetic initial operator",
        password: "Disposable-Control-Only-2026",
      },
      entitlements: policy(0),
    });
    await request("GET", "/health/live");
    await request("GET", "/platform/control/tenants", undefined, 401, "invalid");
    for (const [method, path] of [
      ["POST", "/auth/login"],
      ["POST", "/auth/refresh"],
      ["GET", "/auth/me"],
      ["GET", "/subscriptions/products"],
      ["GET", "/messaging/connections"],
    ])
      await request(method, path, method === "POST" ? {} : undefined, 404);
    const created = await request("POST", "/platform/control/tenants", dto("target"));
    const tenant = created.tenant as { id: string; slug: string };
    await request("GET", "/platform/control/tenants");
    await request("GET", "/platform/control/tenants/" + tenant.id);
    await request("GET", "/platform/control/capabilities");
    const entitlementPath = `/platform/control/tenants/${tenant.id}/entitlements`;
    await request("GET", entitlementPath);
    await request("PUT", entitlementPath, policy(1));
    const member = await admin.tenantMembership.findUniqueOrThrow({
      where: { id: created.membershipId as string },
      include: { user: true, role: true },
    });
    const context = {
      tenantId: tenant.id,
      membershipId: member.id,
      roleId: member.roleId,
      roleKey: member.role.key,
    };
    const tenantAccess = await mint(member.user, context);
    await request("GET", "/tenant/entitlements", undefined, 200, tenantAccess.token);
    await request("GET", "/platform/control/capabilities", undefined, 403, tenantAccess.token);
    await request("GET", "/platform/control/tenants", undefined, 200, readonly.token);
    const caps = await request(
      "GET",
      "/platform/control/capabilities",
      undefined,
      200,
      readonly.token,
    );
    assert.ok(!(caps.permissions as string[]).includes("platform.tenants.update"));
    await request("GET", "/platform/root-tenant", undefined, 403, readonly.token);
    await request("POST", "/platform/control/tenants", dto("readonly-denied"), 403, readonly.token);
    await request("PUT", entitlementPath, policy(2), 403, readonly.token);
    await request(
      "POST",
      `/platform/control/tenants/${tenant.id}/suspend`,
      { expectedStatus: "ACTIVE", confirmSlug: tenant.slug, reason: "Denied reader" },
      403,
      readonly.token,
    );
    checks.push(
      "public-key-only process with restricted SQL credential preserves bootstrap, lists, policy, tenant context and D-014 pending onboarding; stored READONLY role cannot gain authority from an ADMIN token claim",
    );

    // Both allocation tables and connection/catalogue projections are exercised, not merely granted.
    const product = await admin.catalogProduct.create({
      data: { name: "Synthetic tickets", description: "Synthetic fixture", moduleKey: "tickets" },
    });
    await admin.productMembershipAccess.create({
      data: {
        tenantId: tenant.id,
        productId: product.id,
        membershipId: member.id,
        createdByUserId: actor.id,
      },
    });
    const connection = await admin.messagingConnection.create({
      data: { tenantId: tenant.id, name: "Synthetic transport", providerType: "EVOLUTION" },
    });
    await admin.productConnectionAccess.create({
      data: {
        tenantId: tenant.id,
        productId: product.id,
        connectionId: connection.id,
        createdByUserId: actor.id,
      },
    });
    const composition = [
      {
        productId: product.id,
        moduleKey: "tickets",
        items: [
          { kind: "USERS", quantity: 1 },
          { kind: "CONNECTIONS", quantity: 1 },
        ],
      },
    ];
    await request("PUT", entitlementPath, {
      ...policy(2),
      mode: "product_allocations",
      composition,
    });
    await request(
      "PUT",
      entitlementPath,
      {
        ...policy(3),
        mode: "product_allocations",
        composition: [
          {
            ...composition[0],
            items: [
              { kind: "USERS", quantity: 0 },
              { kind: "CONNECTIONS", quantity: 0 },
            ],
          },
        ],
      },
      409,
    );
    for (const [users, connections] of [
      [0, 1],
      [1, 0],
    ]) {
      await request(
        "PUT",
        entitlementPath,
        {
          ...policy(3),
          mode: "product_allocations",
          composition: [
            {
              ...composition[0],
              items: [
                { kind: "USERS", quantity: users },
                { kind: "CONNECTIONS", quantity: connections },
              ],
            },
          ],
        },
        409,
      );
    }
    await request(
      "PUT",
      entitlementPath,
      {
        ...policy(3),
        mode: "product_allocations",
        composition: [{ ...composition[0], moduleKey: "chat" }],
      },
      400,
    );
    const service = new ControlEntitlementsService(runtime as never);
    const actorContext = { userId: actor.id, platformRole: "ADMIN" } as never;
    await assert.rejects(
      service.save(tenant.id, { ...policy(3), mode: "legacy" }, {
        userId: randomUUID(),
        platformRole: "ADMIN",
      } as never),
    );
    assert.equal((await service.read(tenant.id)).policy!.revision, 3);
    const competing = await Promise.allSettled(
      [21, 22].map((maxContacts) =>
        service.save(
          tenant.id,
          { ...policy(3), mode: "legacy", limits: { ...limits, maxContacts } },
          actorContext,
        ),
      ),
    );
    assert.equal(competing.filter((value) => value.status === "fulfilled").length, 1);
    assert.equal((await service.read(tenant.id)).policy!.revision, 4);
    checks.push(
      "product/connection usage prevents quota reductions; audit FK failure rolls policy/marker back and only one concurrent expected revision succeeds under restricted credential",
    );

    const legacy = await admin.tenant.create({
      data: { name: "Synthetic legacy", slug: "legacy-" + suffix },
    });
    const plan = await admin.plan.create({
      data: { code: "legacy-" + suffix, name: "Synthetic legacy plan", features: {}, limits: {} },
    });
    const source = await admin.tenantSubscription.create({
      data: {
        tenantId: legacy.id,
        planId: plan.id,
        status: "ACTIVE",
        currentPeriodEnd: new Date(Date.now() + 600_000),
        featuresSnapshot: features,
        limitsSnapshot: limits,
        compositionSnapshot: Prisma.JsonNull,
      },
    });
    const legacyPath = `/platform/control/tenants/${legacy.id}/entitlements/import-legacy`;
    const imported = await request("POST", legacyPath, {});
    assert.equal((imported.features as Record<string, boolean>).subscriptions, false);
    assert.deepEqual(
      (await admin.tenantSubscription.findUniqueOrThrow({ where: { id: source.id } }))
        .featuresSnapshot,
      features,
    );
    await request("POST", legacyPath, {}, 409);
    checks.push(
      "legacy import keeps snapshots unchanged and preserves current subscriptions=false transformation; repeated import is rejected",
    );

    const customer = await admin.customer.create({
      data: { tenantId: tenant.id, name: "Synthetic portal customer" },
    });
    const branch = await admin.customerBranch.create({
      data: {
        tenantId: tenant.id,
        customerId: customer.id,
        name: "Main",
        city: "Synthetic",
        state: "SP",
      },
    });
    const department = await admin.customerDepartment.create({
      data: { tenantId: tenant.id, customerId: customer.id, name: "Service" },
    });
    const contact = await admin.contact.create({
      data: {
        tenantId: tenant.id,
        customerId: customer.id,
        name: "Synthetic portal contact",
        phone: "5511990000022",
        normalizedPhone: "5511990000022",
      },
    });
    await admin.role.create({
      data: {
        tenantId: tenant.id,
        key: "customer_portal",
        name: "Portal",
        permissions: { create: { permissionId: "tickets.read" } },
      },
    });
    const portal = await admin.customerPortalAccess.create({
      data: {
        tenantId: tenant.id,
        customerId: customer.id,
        contactId: contact.id,
        membershipId: member.id,
        login: member.user.email,
        branchId: branch.id,
        departmentId: department.id,
        accessProfile: "MANAGER",
        active: true,
      },
    });
    const portalAccess = await mint(member.user, {
      ...context,
      roleKey: "customer_portal",
      portalAccessId: portal.id,
    });
    await request("GET", "/tenant/entitlements", undefined, 200, portalAccess.token);
    await admin.customerPortalAccess.update({ where: { id: portal.id }, data: { active: false } });
    await request("GET", "/tenant/entitlements", undefined, 401, portalAccess.token);
    await admin.customerPortalAccess.update({ where: { id: portal.id }, data: { active: true } });
    // A real legacy source prevents the report's native-Control early return and exercises catalogue/composition comparison.
    await admin.tenantSubscription.create({
      data: {
        tenantId: tenant.id,
        planId: plan.id,
        status: "ACTIVE",
        currentPeriodEnd: new Date(Date.now() + 600_000),
        featuresSnapshot: features,
        limitsSnapshot: limits,
        compositionSnapshot: composition,
      },
    });
    async function stateFingerprint() {
      const [state] = await admin.$queryRaw<Array<{ value: string }>>`SELECT md5(concat(
        (SELECT coalesce(jsonb_agg(t ORDER BY key)::text,'[]') FROM platform_settings t),
        (SELECT coalesce(jsonb_agg(t ORDER BY id)::text,'[]') FROM platform_audit_logs t),
        (SELECT coalesce(jsonb_agg(t ORDER BY id)::text,'[]') FROM tenants t),
        (SELECT coalesce(jsonb_agg(t ORDER BY id)::text,'[]') FROM auth_sessions t))) AS value`;
      return state.value;
    }
    const before = await stateFingerprint();
    const preview = await request(
      "GET",
      `/platform/control/tenants/${tenant.id}/reconciliation`,
      undefined,
      200,
      readonly.token,
    );
    assert.equal(preview.complete, true);
    assert.ok(!["not_applicable", "blocked"].includes(String(preview.assessment)));
    assert.ok(
      (preview.allocations as { products: Array<{ productId: string }> }).products.some(
        (item) => item.productId === product.id,
      ),
    );
    assert.equal(preview.readOnly, true);
    assert.equal(preview.migrationAuthorized, false);
    assert.equal(await stateFingerprint(), before);
    // A credential that can write must still be inside a real read-only snapshot in this handler.
    let readOnlyObserved = false;
    const observed = new Proxy(runtime, {
      get(target, key) {
        if (key === "$transaction")
          return <T>(
            work: (tx: Prisma.TransactionClient) => Promise<T>,
            options: {
              isolationLevel?: Prisma.TransactionIsolationLevel;
              maxWait?: number;
              timeout?: number;
            },
          ) =>
            target.$transaction(async (tx) => {
              const result = await work(tx);
              const [state] = await tx.$queryRaw<
                Array<{ ro: string; isolation: string }>
              >`SELECT current_setting('transaction_read_only') AS ro, current_setting('transaction_isolation') AS isolation`;
              assert.equal(state.ro, "on");
              assert.equal(state.isolation, "repeatable read");
              await tx.$executeRawUnsafe("SAVEPOINT control_read_only_probe");
              await assert.rejects(
                tx.$executeRaw`UPDATE tenants SET "updatedAt"=now() WHERE false`,
                (error: unknown) => (error as { meta?: { code?: string } }).meta?.code === "25006",
              );
              await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT control_read_only_probe");
              await tx.$executeRawUnsafe("RELEASE SAVEPOINT control_read_only_probe");
              readOnlyObserved = true;
              return result;
            }, options);
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    await new ControlReconciliationService(observed as never).preview(tenant.id);
    assert.equal(readOnlyObserved, true);
    assert.equal(await stateFingerprint(), before);
    checks.push(
      "Portal Manager context validates active cadastral links; reconciliation traverses nonempty allocations/connections/Portal and remains REPEATABLE READ READ ONLY with SQLSTATE 25006 even using a write-capable credential",
    );

    const rootCreated = await request("POST", "/platform/control/tenants", dto("root"));
    const root = rootCreated.tenant as { id: string; slug: string };
    const rootPath = "/platform/root-tenant";
    await request("GET", rootPath);
    const memberships = await admin.tenantMembership.count();
    await request("PUT", rootPath, { tenantId: root.id, confirmRootTenantId: root.id }, 403);
    assert.equal(await admin.tenantMembership.count(), memberships);
    const operationalRole = await admin.role.create({
      data: {
        tenantId: root.id,
        key: "root_operator",
        name: "Root operator",
        permissions: { create: { permissionId: "contacts.read" } },
      },
    });
    const operational = await admin.tenantMembership.create({
      data: { tenantId: root.id, userId: actor.id, roleId: operationalRole.id },
    });
    await request("PUT", rootPath, { tenantId: root.id, confirmRootTenantId: root.id });
    await request(
      "POST",
      `/platform/control/tenants/${root.id}/suspend`,
      { expectedStatus: "ACTIVE", confirmSlug: root.slug, reason: "Root lifecycle denied" },
      409,
    );
    // Explicit synthetic fixture completion; product does not finish onboarding automatically.
    await admin.tenantOnboarding.update({
      where: { tenantId: root.id },
      data: { status: "COMPLETED", completedAt: new Date() },
    });
    const rootMember = await admin.tenantMembership.findUniqueOrThrow({
      where: { id: rootCreated.membershipId as string },
      include: { user: true, role: true },
    });
    const rootAccess = await mint(rootMember.user, {
      tenantId: root.id,
      membershipId: rootMember.id,
      roleId: rootMember.roleId,
      roleKey: rootMember.role.key,
    });
    const rootEntitlements = await request(
      "GET",
      "/tenant/entitlements",
      undefined,
      200,
      rootAccess.token,
    );
    for (const value of Object.values(rootEntitlements.features as Record<string, boolean>))
      assert.equal(value, true);
    await request("GET", "/platform/control/capabilities", undefined, 403, rootAccess.token);
    const derived = await mint(actor, {
      tenantId: root.id,
      membershipId: operational.id,
      roleId: operationalRole.id,
      roleKey: operationalRole.key,
      parentSessionId: central.session.id,
    });
    await request("GET", "/tenant/entitlements", undefined, 200, derived.token);
    checks.push(
      "root selection requires an existing operational membership, never creates one; migrated root availability does not grant global authority and root lifecycle remains protected",
    );

    const statusPath = `/platform/control/tenants/${tenant.id}`;
    await request("POST", statusPath + "/suspend", {
      expectedStatus: "ACTIVE",
      confirmSlug: tenant.slug,
      reason: "Synthetic suspension",
    });
    await request("POST", statusPath + "/reactivate", {
      expectedStatus: "SUSPENDED",
      confirmSlug: tenant.slug,
      reason: "Synthetic reactivation",
    });
    await request("POST", statusPath + "/suspend", {
      expectedStatus: "ACTIVE",
      confirmSlug: tenant.slug,
      reason: "Synthetic final suspension",
    });
    await request("POST", statusPath + "/terminate", {
      expectedStatus: "SUSPENDED",
      confirmSlug: tenant.slug,
      reason: "Synthetic termination",
    });
    assert.equal(
      (await admin.tenant.findUniqueOrThrow({ where: { id: tenant.id } })).status,
      "TERMINATED",
    );
    const activeImpersonation = await admin.impersonationSession.create({
      data: {
        actorUserId: actor.id,
        tenantId: root.id,
        impersonatedMembershipId: rootMember.id,
        reason: "Synthetic active impersonation",
        expiresAt: new Date(Date.now() + 600_000),
      },
    });
    await request("POST", "/platform/control/tenants", dto("impersonation-denied"), 403);
    await admin.impersonationSession.update({
      where: { id: activeImpersonation.id },
      data: { status: "STOPPED", stoppedAt: new Date() },
    });
    await admin.authSession.update({
      where: { id: central.session.id },
      data: { revokedAt: new Date() },
    });
    await request("GET", "/platform/control/capabilities", undefined, 401);
    await request("GET", "/tenant/entitlements", undefined, 401, derived.token);
    assert.equal(shapes.size, 14);
    checks.push(
      "all fourteen business method/route combinations plus liveness work with the dedicated credential; active impersonation blocks high-risk action, revoked central/derived HTTP sessions are rejected; no realtime finding was changed",
    );
    const boundaries = await profile.verify();
    process.stdout.write(
      JSON.stringify({
        result: "CONTROL_DATABASE_PROFILE_PROOF_PASSED",
        businessRouteShapes: shapes.size,
        livenessChecked: true,
        publicKeyOnlyConsumer: true,
        restrictedDatabaseCredential: true,
        independentConsumerProcess: true,
        checks,
        boundaries,
        currentTenantsMigrated: 0,
        productionChanged: false,
        deferredCorrectionsApplied: false,
      }) + "\n",
    );
  } finally {
    if (child && child.exitCode === null && child.connected) {
      const exit = once(child, "exit");
      child.send("close");
      const timer = setTimeout(() => child?.kill("SIGKILL"), 10_000);
      await exit;
      clearTimeout(timer);
    } else if (child && child.exitCode === null) child.kill("SIGKILL");
    await profile?.close();
    await admin.$disconnect();
  }
}
(process.argv[2] === "--consumer" ? consumerProcess() : main()).catch((error) => {
  process.stderr.write(
    `CONTROL_DATABASE_PROFILE_PROOF_FAILED: ${error instanceof Error ? error.message : "unknown"}\n`,
  );
  process.exitCode = 1;
});
