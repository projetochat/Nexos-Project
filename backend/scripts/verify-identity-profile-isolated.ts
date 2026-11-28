import "reflect-metadata";
import assert from "node:assert/strict";
import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createHash, generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { hash, compare } from "bcryptjs";
import { PrismaClient, Prisma } from "../src/generated/prisma";
import { startServiceApplication } from "../src/service-composition/http-application";
import { IdentityModule } from "../src/service-composition/identity.module";
import { ControlEntitlementsService } from "../src/control/control-entitlements.service";
import { CONTROL_FEATURE_KEYS, CONTROL_LIMIT_KEYS } from "../src/control/control-policy";
import { seedTenantRoles } from "../src/platform/tenant-role-seed";
import { prepareIdentityProfileProof } from "./verify-identity-profile-helper-isolated";

function fixtureOnly() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
}
function stringField(record: Record<string, unknown>, key: string) {
  assert.equal(typeof record[key], "string", `Expected ${key}`);
  return record[key] as string;
}
const tokenHash = (value: string) => createHash("sha256").update(value.trim()).digest("hex");
async function issuerProcess() {
  fixtureOnly();
  assert.match(new URL(process.env.DATABASE_URL!).username, /^trixus_identity_runtime_[a-f0-9]+$/);
  assert.equal(process.env.TRIXUS_TEST_DATABASE_URL, undefined);
  assert.equal(process.env.JWT_SECRET, undefined);
  assert.equal(process.env.TRIXUS_LOGIN_METRICS_ENABLED, "true");
  const app = await startServiceApplication(IdentityModule, 0, "issuer");
  process.send?.({ url: await app.getUrl() });
  process.on("message", (value) => {
    if (value === "close") void app.close().then(() => process.disconnect());
  });
}
async function main() {
  fixtureOnly();
  const admin = new PrismaClient();
  let profile: Awaited<ReturnType<typeof prepareIdentityProfileProof>> | undefined;
  let child: ChildProcess | undefined;
  const checks: string[] = [],
    shapes = new Set<string>();
  try {
    profile = await prepareIdentityProfileProof(admin);
    const suffix = randomUUID(),
      password = "Identity-Proof-Only-2026",
      nextPassword = "Identity-Next-Only-2026";
    const passwordHash = await hash(password, 10);
    const actor = await admin.user.create({
      data: {
        email: `issuer-actor-${suffix}@architecture.invalid`,
        name: "Synthetic global operator",
        passwordHash,
        platformRole: "ADMIN",
      },
    });
    const user = await admin.user.create({
      data: {
        email: `issuer-user-${suffix}@architecture.invalid`,
        name: "Global immutable fixture",
        passwordHash,
      },
    });
    const features = Object.fromEntries(CONTROL_FEATURE_KEYS.map((key) => [key, key !== "chat"]));
    const limits = Object.fromEntries(CONTROL_LIMIT_KEYS.map((key) => [key, 50]));
    async function tenantFixture(tag: string) {
      const tenant = await admin.tenant.create({
        data: { name: "Identity " + tag, slug: `identity-${tag}-${suffix}` },
      });
      const roles = await seedTenantRoles(admin as never, tenant.id);
      await new ControlEntitlementsService(admin as never).save(
        tenant.id,
        {
          expectedRevision: 0,
          mode: "legacy",
          features,
          limits,
          reason: "Disposable identity fixture",
        },
        { userId: actor.id, platformRole: "ADMIN" } as never,
      );
      await admin.tenantOnboarding.create({ data: { tenantId: tenant.id, status: "PENDING" } });
      const department = await admin.department.findFirstOrThrow({
        where: { tenantId: tenant.id },
      });
      return { tenant, roles, department };
    }
    const a = await tenantFixture("a"),
      b = await tenantFixture("b"),
      root = await tenantFixture("root");
    const memberA = await admin.tenantMembership.create({
      data: { tenantId: a.tenant.id, userId: user.id, roleId: a.roles.agent.id },
    });
    const memberB = await admin.tenantMembership.create({
      data: { tenantId: b.tenant.id, userId: user.id, roleId: b.roles.agent.id },
    });
    await admin.departmentMembership.create({
      data: { tenantId: a.tenant.id, membershipId: memberA.id, departmentId: a.department.id },
    });
    await admin.departmentMembership.create({
      data: { tenantId: b.tenant.id, membershipId: memberB.id, departmentId: b.department.id },
    });
    const replacementDepartment = await admin.department.create({
      data: { tenantId: b.tenant.id, name: "Replacement fixture" },
    });
    const rootRole = await admin.role.create({
      data: {
        tenantId: root.tenant.id,
        key: "root_reader",
        name: "Root reader",
        permissions: { create: { permissionId: "contacts.read" } },
      },
    });
    await admin.tenantMembership.create({
      data: { tenantId: root.tenant.id, userId: actor.id, roleId: rootRole.id },
    });
    await admin.platformSetting.create({
      data: {
        key: "root_tenant_registry",
        value: { tenantId: root.tenant.id },
        updatedByUserId: actor.id,
      },
    });
    // Explicit fixture state; no product onboarding is completed by this implementation.
    await admin.tenantOnboarding.update({
      where: { tenantId: root.tenant.id },
      data: { status: "COMPLETED", completedAt: new Date() },
    });
    const portalRole = await admin.role.create({
      data: {
        tenantId: a.tenant.id,
        key: "customer_portal",
        name: "Portal",
        permissions: {
          create: [{ permissionId: "tickets.read" }, { permissionId: "tickets.create" }],
        },
      },
    });
    async function portalFixture(tag: string, login: string, active = true) {
      const customer = await admin.customer.create({
        data: { tenantId: a.tenant.id, name: "Synthetic " + tag },
      });
      const branch = await admin.customerBranch.create({
        data: {
          tenantId: a.tenant.id,
          customerId: customer.id,
          name: "Main",
          city: "Synthetic",
          state: "SP",
        },
      });
      const department = await admin.customerDepartment.create({
        data: { tenantId: a.tenant.id, customerId: customer.id, name: "Service" },
      });
      const contact = await admin.contact.create({
        data: {
          tenantId: a.tenant.id,
          customerId: customer.id,
          name: "Portal " + tag,
          phone: "5511" + String(Date.now()) + tag,
          normalizedPhone: "5511" + String(Date.now()) + tag,
        },
      });
      const access = await admin.customerPortalAccess.create({
        data: {
          tenantId: a.tenant.id,
          customerId: customer.id,
          contactId: contact.id,
          membershipId: active ? memberA.id : null,
          userId: active ? user.id : null,
          login,
          accessProfile: "MANAGER",
          branchId: branch.id,
          departmentId: department.id,
          active,
        },
      });
      return { customer, branch, department, contact, access };
    }
    const alias = "alias-" + suffix;
    const linkA = await portalFixture("one", alias),
      linkB = await portalFixture("two", alias);
    const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      DATABASE_URL: profile.databaseUrl,
      TRIXUS_ROOT_TENANT_ID: "",
      TRIXUS_JWT_ASYMMETRIC_ENABLED: "true",
      TRIXUS_AUTH_TOKEN_ROLE: "issuer",
      TRIXUS_JWT_PRIVATE_KEY: keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      TRIXUS_JWT_PUBLIC_KEY: keys.publicKey.export({ type: "spki", format: "pem" }).toString(),
      JWT_REFRESH_SECRET: randomBytes(32).toString("hex"),
      TRIXUS_LOGIN_METRICS_ENABLED: "true",
      TRIXUS_LOGIN_METRICS_SOURCE_ID: "identity-profile-proof",
      TRIXUS_LOGIN_METRICS_ENVIRONMENT: "local",
      TRIXUS_LOGIN_METRICS_KEY: randomBytes(32).toString("hex"),
      TRIXUS_LOGIN_METRICS_START_AT: "2020-01-01T00:00:00.000Z",
      TRIXUS_LOGIN_METRICS_COLLECTOR: "false",
      TRIXUS_LOGIN_METRICS_CENTRAL_URL: "https://metrics.architecture.invalid",
    };
    delete env.JWT_SECRET;
    delete env.TRIXUS_TEST_DATABASE_URL;
    child = fork(__filename, ["--issuer"], { env, stdio: ["ignore", "ignore", "inherit", "ipc"] });
    const base = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Identity issuer startup timeout")), 30_000);
      child!.once("message", (value) => {
        clearTimeout(timer);
        resolve((value as { url: string }).url);
      });
      child!.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error("Identity issuer exited: " + code));
      });
      child!.once("error", reject);
    });
    let platformToken = "";
    async function request(
      method: string,
      path: string,
      body?: unknown,
      expected = method === "POST" ? 201 : 200,
      token = platformToken,
    ) {
      const response = await fetch(base + "/api" + path, {
        method,
        headers: { "content-type": "application/json", authorization: "Bearer " + token },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const result = (await response.json()) as Record<string, unknown>;
      assert.equal(
        response.status,
        expected,
        `${method} ${path.split("?")[0]}: ${JSON.stringify(result)}`,
      );
      if (expected < 300 && path !== "/health/live") shapes.add(method + " " + path.split("?")[0]);
      return result;
    }
    await request("GET", "/health/live");
    for (const path of [
      "/platform/control/tenants",
      "/subscriptions/products",
      "/customers",
      "/messaging/connections",
      "/login-metrics/v1/counts",
    ])
      await request("GET", path, undefined, 404);
    const central = await request("POST", "/auth/platform/login", { email: actor.email, password });
    platformToken = stringField(central, "accessToken");
    const sessionsBefore = await admin.authSession.count();
    const selection = await request("POST", "/auth/login", { email: user.email, password });
    assert.equal(selection.tenantSelectionRequired, true);
    assert.equal(await admin.authSession.count(), sessionsBefore);
    const selected = await request("POST", "/auth/tenant/select", {
      selectionToken: stringField(selection, "tenantSelectionToken"),
      selectionId: "membership:" + memberA.id,
    });
    const tenantToken = stringField(selected, "accessToken");
    await request("GET", "/auth/me", undefined, 200, tenantToken);
    await request("POST", "/auth/refresh", { refreshToken: stringField(selected, "refreshToken") });
    await request("POST", "/auth/tenant/login", {
      email: user.email,
      password,
      tenantSlug: b.tenant.slug,
    });
    const beforePortal = await admin.authSession.count();
    const portalSelection = await request("POST", "/auth/portal/login", {
      login: alias,
      password,
      tenantSlug: a.tenant.slug,
    });
    assert.equal(portalSelection.tenantSelectionRequired, true);
    assert.equal(await admin.authSession.count(), beforePortal);
    const portalOne = await request("POST", "/auth/portal/select", {
      selectionToken: stringField(portalSelection, "tenantSelectionToken"),
      selectionId: "portal:" + linkA.access.id,
    });
    const portalTwo = await request("POST", "/auth/portal/select", {
      selectionToken: stringField(portalSelection, "tenantSelectionToken"),
      selectionId: "portal:" + linkB.access.id,
    });
    const meOne = await request(
      "GET",
      "/auth/me",
      undefined,
      200,
      stringField(portalOne, "accessToken"),
    );
    const meTwo = await request(
      "GET",
      "/auth/me",
      undefined,
      200,
      stringField(portalTwo, "accessToken"),
    );
    assert.equal(
      (meOne.portalAccess as { customer: { id: string } }).customer.id,
      linkA.customer.id,
    );
    assert.equal(
      (meTwo.portalAccess as { customer: { id: string } }).customer.id,
      linkB.customer.id,
    );
    await admin.customerPortalAccess.update({
      where: { id: linkA.access.id },
      data: { active: false },
    });
    await request("GET", "/auth/me", undefined, 401, stringField(portalOne, "accessToken"));
    await request("GET", "/auth/me", undefined, 200, stringField(portalTwo, "accessToken"));
    await request("GET", "/auth/me", undefined, 200, tenantToken);
    await request("POST", "/auth/logout", undefined, 201, tenantToken);
    await request(
      "POST",
      "/auth/refresh",
      { refreshToken: stringField(selected, "refreshToken") },
      401,
    );
    checks.push(
      "RS issuer uses dedicated SQL credential; internal/Portal destination selection creates no session before choice, preserves two independent Portal links and internal membership, and scoped revocation/logout are enforced",
    );

    const forgot = await request("POST", "/auth/password/forgot", { email: user.email });
    const resetToken = new URL(stringField(forgot, "resetUrl")).searchParams.get("reset");
    assert.ok(resetToken);
    await request("POST", "/auth/password/reset", { token: resetToken, password: nextPassword });
    await request("GET", "/auth/me", undefined, 401, stringField(portalTwo, "accessToken"));
    await request(
      "POST",
      "/auth/password/reset",
      { token: resetToken, password: nextPassword },
      401,
    );
    await request("POST", "/auth/tenant/login", {
      email: user.email,
      password: nextPassword,
      tenantSlug: a.tenant.slug,
    });
    checks.push(
      "forgot/reset use current local test-token exposure, consume reset token once and revoke all sessions of the identity without changing other identities",
    );

    async function invitation(
      email: string,
      roleId: string,
      tenantId: string,
      extra: Partial<Prisma.UserInvitationUncheckedCreateInput> = {},
    ) {
      const token = randomBytes(24).toString("hex");
      const row = await admin.userInvitation.create({
        data: {
          tenantId,
          email,
          roleId,
          tokenHash: tokenHash(token),
          expiresAt: new Date(Date.now() + 600_000),
          ...extra,
        },
      });
      return { token, row };
    }
    const newEmail = `invited-${suffix}@architecture.invalid`;
    const invite = await invitation(newEmail, b.roles.agent.id, b.tenant.id, {
      departmentIds: [replacementDepartment.id],
    });
    await request("GET", "/auth/invitations/preview?token=" + invite.token);
    await admin.$executeRawUnsafe(
      `CREATE FUNCTION identity_invitation_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic identity invitation storage fault'; END $$`,
    );
    await admin.$executeRawUnsafe(
      `CREATE TRIGGER identity_invitation_fault BEFORE UPDATE ON user_invitations FOR EACH ROW WHEN (NEW.status='ACCEPTED') EXECUTE FUNCTION identity_invitation_fault()`,
    );
    try {
      await request(
        "POST",
        "/auth/invitations/accept",
        { token: invite.token, password: nextPassword, name: "New invitation fixture" },
        500,
      );
      assert.equal(await admin.user.count({ where: { email: newEmail } }), 0);
      assert.equal(
        (await admin.userInvitation.findUniqueOrThrow({ where: { id: invite.row.id } })).status,
        "PENDING",
      );
    } finally {
      await admin.$executeRawUnsafe("DROP TRIGGER identity_invitation_fault ON user_invitations");
      await admin.$executeRawUnsafe("DROP FUNCTION identity_invitation_fault()");
    }
    const accepted = await request("POST", "/auth/invitations/accept", {
      token: invite.token,
      password: nextPassword,
      name: "New invitation fixture",
    });
    const createdUser = await admin.user.findUniqueOrThrow({ where: { email: newEmail } });
    assert.equal(createdUser.platformRole, "USER");
    assert.equal(await compare(nextPassword, createdUser.passwordHash), true);
    const beforeExisting = await admin.user.findUniqueOrThrow({ where: { id: user.id } });
    const existingInvite = await invitation(user.email, b.roles.tenant_admin.id, b.tenant.id, {
      departmentIds: [replacementDepartment.id],
    });
    await request(
      "POST",
      "/auth/invitations/accept",
      {
        token: existingInvite.token,
        password: "Incorrect-Existing-Only-2026",
        name: "Must not overwrite",
      },
      401,
    );
    assert.deepEqual(
      await admin.user.findUniqueOrThrow({ where: { id: user.id } }),
      beforeExisting,
    );
    await request("POST", "/auth/invitations/accept", {
      token: existingInvite.token,
      password: nextPassword,
      name: "Must not overwrite",
    });
    assert.deepEqual(
      await admin.user.findUniqueOrThrow({ where: { id: user.id } }),
      beforeExisting,
    );
    const departments = await admin.departmentMembership.findMany({
      where: { membershipId: memberB.id },
    });
    assert.deepEqual(
      departments.map((row) => row.departmentId),
      [replacementDepartment.id],
    );
    checks.push(
      "invitation storage fault rolls new identity/membership/department links back; new accepted identity retains USER default, existing identity requires its own password and remains byte-for-byte unchanged while department links are replaced",
    );

    const pendingPortal = await portalFixture("three", "new-alias-" + suffix, false);
    const portalInvite = await invitation(user.email, portalRole.id, a.tenant.id, {
      contactId: pendingPortal.contact.id,
      portalAccessId: pendingPortal.access.id,
    });
    const stalePortalInvite = await invitation(user.email, portalRole.id, a.tenant.id, {
      contactId: pendingPortal.contact.id,
      portalAccessId: pendingPortal.access.id,
    });
    const originalMember = await admin.tenantMembership.findUniqueOrThrow({
      where: { id: memberA.id },
    });
    await request("GET", "/auth/invitations/preview?token=" + portalInvite.token);
    const portalAccepted = await request("POST", "/auth/invitations/accept", {
      token: portalInvite.token,
      password: nextPassword,
    });
    await request("GET", "/auth/me", undefined, 200, stringField(portalAccepted, "accessToken"));
    assert.deepEqual(
      await admin.tenantMembership.findUniqueOrThrow({ where: { id: memberA.id } }),
      originalMember,
    );
    assert.equal(
      (await admin.userInvitation.findUniqueOrThrow({ where: { id: stalePortalInvite.row.id } }))
        .status,
      "REVOKED",
    );
    const linked = await admin.customerPortalAccess.findUniqueOrThrow({
      where: { id: pendingPortal.access.id },
    });
    assert.equal(linked.userId, user.id);
    assert.equal(linked.membershipId, memberA.id);
    checks.push(
      "Portal invitation binds an independent access to the existing identity/membership, preserves internal role and revokes other pending invitations for that link",
    );

    const temporary = "Trixus@2026",
      changed = "Initial-Changed-Only-2026";
    const tempUser = await admin.user.create({
      data: {
        email: `temporary-${suffix}@architecture.invalid`,
        name: "Temporary fixture",
        passwordHash: await hash(temporary, 10),
      },
    });
    const tempMember = await admin.tenantMembership.create({
      data: { tenantId: a.tenant.id, userId: tempUser.id, roleId: a.roles.tenant_admin.id },
    });
    const tempInvite = await invitation(tempUser.email, a.roles.tenant_admin.id, a.tenant.id);
    const oldReset = await admin.passwordResetToken.create({
      data: {
        userId: tempUser.id,
        tokenHash: randomBytes(32).toString("hex"),
        expiresAt: new Date(Date.now() + 600_000),
      },
    });
    const oldSession = await admin.authSession.create({
      data: {
        userId: tempUser.id,
        tenantId: a.tenant.id,
        membershipId: tempMember.id,
        expiresAt: new Date(Date.now() + 600_000),
      },
    });
    const setup = await request("POST", "/auth/tenant/login", {
      email: tempUser.email,
      password: temporary,
      tenantSlug: a.tenant.slug,
    });
    assert.equal(setup.passwordChangeRequired, true);
    const setupToken = stringField(setup, "passwordSetupToken");
    await request(
      "POST",
      "/auth/password/required-change",
      { setupToken, newPassword: changed, confirmPassword: "Mismatch-Only-2026" },
      403,
    );
    const originalTenant = await admin.tenant.findUniqueOrThrow({ where: { id: a.tenant.id } });
    await admin.$executeRawUnsafe(
      `CREATE FUNCTION identity_setup_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic identity setup storage fault'; END $$`,
    );
    await admin.$executeRawUnsafe(
      `CREATE TRIGGER identity_setup_fault BEFORE INSERT ON platform_audit_logs FOR EACH ROW WHEN (NEW.action='tenant_administrator.initial_password_changed') EXECUTE FUNCTION identity_setup_fault()`,
    );
    try {
      await request(
        "POST",
        "/auth/password/required-change",
        { setupToken, newPassword: changed, confirmPassword: changed },
        500,
      );
      assert.deepEqual(
        await admin.user.findUniqueOrThrow({ where: { id: tempUser.id } }),
        tempUser,
      );
      assert.equal(
        (await admin.userInvitation.findUniqueOrThrow({ where: { id: tempInvite.row.id } })).status,
        "PENDING",
      );
      assert.equal(
        (await admin.passwordResetToken.findUniqueOrThrow({ where: { id: oldReset.id } })).usedAt,
        null,
      );
      assert.equal(
        (await admin.authSession.findUniqueOrThrow({ where: { id: oldSession.id } })).revokedAt,
        null,
      );
      assert.deepEqual(
        await admin.tenant.findUniqueOrThrow({ where: { id: a.tenant.id } }),
        originalTenant,
      );
    } finally {
      await admin.$executeRawUnsafe("DROP TRIGGER identity_setup_fault ON platform_audit_logs");
      await admin.$executeRawUnsafe("DROP FUNCTION identity_setup_fault()");
    }
    const completed = await request("POST", "/auth/password/required-change", {
      setupToken,
      newPassword: changed,
      confirmPassword: changed,
    });
    await request("GET", "/auth/me", undefined, 200, stringField(completed, "accessToken"));
    assert.ok(
      (await admin.authSession.findUniqueOrThrow({ where: { id: oldSession.id } })).revokedAt,
    );
    assert.ok(
      (await admin.passwordResetToken.findUniqueOrThrow({ where: { id: oldReset.id } })).usedAt,
    );
    assert.ok((await admin.tenant.findUniqueOrThrow({ where: { id: a.tenant.id } })).authRevokedAt);
    assert.equal(
      (await admin.userInvitation.findUniqueOrThrow({ where: { id: tempInvite.row.id } })).status,
      "ACCEPTED",
    );
    await request("GET", "/auth/me", undefined, 200, stringField(accepted, "accessToken"));
    checks.push(
      "required-password setup keeps validation, advisory-lock transaction, audit storage rollback and final credential/token/session/tenant revocation effects; other tenant identity stays accessible",
    );

    const operational = await request("POST", "/platform/operational-context");
    const operationalToken = stringField(operational, "accessToken");
    const operationalMe = await request("GET", "/auth/me", undefined, 200, operationalToken);
    assert.equal((operationalMe.tenant as { id: string }).id, root.tenant.id);
    assert.deepEqual(operationalMe.permissions, ["contacts.read"]);
    await request("POST", "/auth/refresh", {
      refreshToken: stringField(operational, "refreshToken"),
    });
    await request("POST", "/auth/logout", undefined, 201, platformToken);
    await request("GET", "/auth/me", undefined, 401, operationalToken);
    await request(
      "POST",
      "/auth/refresh",
      { refreshToken: stringField(operational, "refreshToken") },
      401,
    );
    const [metrics] = await admin.$queryRaw<Array<{ audits: number; outbox: number }>>`SELECT
      (SELECT count(*)::int FROM platform_audit_logs WHERE action='auth.tenant.login') AS audits,
      (SELECT count(*)::int FROM outbox_events WHERE type='LOGIN_METRIC_V1') AS outbox`;
    assert.ok(metrics.audits > 0);
    assert.equal(metrics.outbox, metrics.audits);
    const metricRows = await admin.outboxEvent.findMany({ where: { type: "LOGIN_METRIC_V1" } });
    for (const row of metricRows) {
      assert.equal(row.status, "PENDING");
      const payload = row.payload as Record<string, unknown>;
      assert.equal(payload.sourceId, "identity-profile-proof");
      for (const field of ["userId", "email", "password", "sessionId", "sid"])
        assert.equal(payload[field], undefined);
    }
    assert.equal(shapes.size, 15);
    checks.push(
      "operational root context keeps its own limited role and parent expiry/revocation over HTTP; all 15 route shapes plus liveness exercised with login metrics enabled and no dispatcher/collector or external sends",
    );
    const dependencyToken = stringField(accepted, "accessToken");
    const dependencyRole = new URL(profile.databaseUrl).username;
    assert.match(dependencyRole, /^trixus_identity_runtime_[a-f0-9]+$/);
    await request("GET", "/auth/me", undefined, 200, dependencyToken);
    await admin.$executeRawUnsafe(
      `REVOKE SELECT ("revokedAt") ON auth_sessions FROM "${dependencyRole}"`,
    );
    try {
      await request("GET", "/auth/me", undefined, 500, dependencyToken);
    } finally {
      await admin.$executeRawUnsafe(
        `GRANT SELECT ("revokedAt") ON auth_sessions TO "${dependencyRole}"`,
      );
    }
    await request("GET", "/auth/me", undefined, 200, dependencyToken);
    checks.push(
      "real SQL dependency privilege failure denies profile instead of accepting cached identity; the same valid session works after restoring the reviewed grant",
    );
    const boundaries = await profile.verify();
    process.stdout.write(
      JSON.stringify({
        result: "IDENTITY_DATABASE_PROFILE_PROOF_PASSED",
        businessRouteShapes: shapes.size,
        livenessChecked: true,
        independentIssuerProcess: true,
        restrictedDatabaseCredential: true,
        loginMetricsEnabled: true,
        loginMetricEvents: metrics.outbox,
        checks,
        boundaries,
        currentEnvironmentsChanged: false,
        deferredCorrectionsApplied: false,
        externalMessagesSent: false,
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
(process.argv[2] === "--issuer" ? issuerProcess() : main()).catch((error) => {
  process.stderr.write(
    `IDENTITY_DATABASE_PROFILE_PROOF_FAILED: ${error instanceof Error ? error.message : "unknown"}\n`,
  );
  process.exitCode = 1;
});
