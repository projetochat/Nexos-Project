import "reflect-metadata";
import { prepareControlProvisioningProfileProof } from "./verify-control-provisioning-profile-helper-isolated";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { ConflictException } from "@nestjs/common";
import { createInitialTenantAdministrator } from "../src/auth/provisioning/initial-administrator";
import { hash, compare } from "bcryptjs";
import { PrismaClient } from "../src/generated/prisma";
import { ControlTenantsService } from "../src/control/control-tenants.service";
import { ControlEntitlementsService } from "../src/control/control-entitlements.service";
import { CONTROL_FEATURE_KEYS, CONTROL_LIMIT_KEYS } from "../src/control/control-policy";
import {
  TENANT_ADMIN_PERMISSIONS,
  AGENT_PERMISSIONS,
  SUPERVISOR_PERMISSIONS,
} from "../src/auth/permissions.constants";
import { seedTenantRoles } from "../src/platform/tenant-role-seed";
import { initializeTenantOnboarding } from "../src/onboarding/onboarding.persistence";
import type { AuthenticatedUser } from "../src/auth/auth.types";
import type { CreateControlTenantDto } from "../src/control/control-tenants.dto";

async function main() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  assert.match(process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN ?? "", /^[0-9a-f]{48}$/);
  const db = new PrismaClient();
  const checks: string[] = [];
  let profile: Awaited<ReturnType<typeof prepareControlProvisioningProfileProof>> | undefined;
  try {
    const [target] = await db.$queryRaw<Array<{ database: string; marker: string | null }>>`
      SELECT current_database() AS database, current_setting('trixus.architecture_disposable', true) AS marker`;
    assert.equal(target.database, "trixus_test_architecture");
    assert.equal(target.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    profile = await prepareControlProvisioningProfileProof(db);
    const runtime = profile.runtime;
    const suffix = randomUUID(),
      password = "Boundary-Proof-Only-2026";
    const actor = await db.user.create({
      data: {
        email: `boundary-actor-${suffix}@architecture.invalid`,
        name: "Boundary proof actor",
        passwordHash: await hash(password, 10),
        platformRole: "ADMIN",
      },
    });
    const current = {
      userId: actor.id,
      platformRole: "ADMIN",
      surface: "platform",
    } as AuthenticatedUser;
    const service = new ControlTenantsService(
      runtime as never,
      new ControlEntitlementsService(runtime as never),
    );
    const input = (slug: string, maxUsers = 20): CreateControlTenantDto =>
      ({
        name: "Boundary tenant",
        slug,
        initialStatus: "ACTIVE",
        locale: "pt-BR",
        timezone: "America/Sao_Paulo",
        admin: { name: "Boundary administrator", email: `${slug}@architecture.invalid`, password },
        entitlements: {
          expectedRevision: 0,
          mode: "legacy",
          features: Object.fromEntries(CONTROL_FEATURE_KEYS.map((key) => [key, key !== "chat"])),
          limits: { ...Object.fromEntries(CONTROL_LIMIT_KEYS.map((key) => [key, 20])), maxUsers },
          reason: "Isolated participant proof",
        },
      }) as CreateControlTenantDto;
    // Fresh synthetic DB only: ensure a catalogue INSERT can fail, even if migrations seeded this ID.
    assert.equal(await db.rolePermission.count(), 0);
    await db.permission.deleteMany({ where: { id: TENANT_ADMIN_PERMISSIONS[0] } });
    async function catalogHash() {
      return createHash("sha256")
        .update(JSON.stringify(await db.permission.findMany({ orderBy: { id: "asc" } })))
        .digest("hex");
    }
    const beforeCatalog = await catalogHash();
    const beforeActor = await db.user.findUniqueOrThrow({ where: { id: actor.id } });
    const phases = [
      { table: "tenants", label: "tenant" },
      { table: "departments", label: "department" },
      { table: "permissions", label: "catalogue" },
      { table: "roles", label: "roles" },
      { table: "role_permissions", label: "role-permission links" },
      { table: "tenant_onboarding_states", label: "onboarding" },
      { table: "users", label: "new global user" },
      { table: "tenant_memberships", label: "membership" },
      {
        table: "platform_settings",
        label: "policy",
        when: `NEW.key LIKE 'tenant_control_policy:%'`,
      },
      {
        table: "platform_settings",
        label: "marker",
        when: `NEW.key LIKE 'tenant_control_migrated:%'`,
      },
      {
        table: "platform_audit_logs",
        label: "entitlement audit",
        when: `NEW.action = 'control.entitlements.changed'`,
      },
      {
        table: "platform_audit_logs",
        label: "final tenant audit",
        when: `NEW.action = 'control.tenant.created'`,
      },
    ];
    async function assertNoResidue(dto: CreateControlTenantDto) {
      assert.equal(await db.tenant.count({ where: { slug: dto.slug } }), 0);
      assert.equal(await db.user.count({ where: { email: dto.admin.email } }), 0);
      assert.equal(await db.department.count(), 0);
      assert.equal(await db.role.count(), 0);
      assert.equal(await db.rolePermission.count(), 0);
      assert.equal(await db.tenantMembership.count(), 0);
      assert.equal(await db.tenantOnboarding.count(), 0);
      assert.equal(await db.platformSetting.count(), 0);
      assert.equal(await db.platformAuditLog.count(), 0);
      assert.equal(await catalogHash(), beforeCatalog);
      assert.deepEqual(await db.user.findUniqueOrThrow({ where: { id: actor.id } }), beforeActor);
    }
    for (const [index, phase] of phases.entries()) {
      const dto = input(`boundary-${index}-${suffix}`);
      await db.$executeRawUnsafe(
        `CREATE OR REPLACE FUNCTION architecture_boundary_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic provisioning participant fault'; END $$`,
      );
      try {
        await db.$executeRawUnsafe(
          `CREATE TRIGGER architecture_boundary_fault AFTER INSERT ON "${phase.table}" FOR EACH ROW ${phase.when ? `WHEN (${phase.when})` : ""} EXECUTE FUNCTION architecture_boundary_fault()`,
        );
        await assert.rejects(
          service.create(dto, current),
          /synthetic provisioning participant fault/,
        );
      } finally {
        await db.$executeRawUnsafe(
          `DROP TRIGGER IF EXISTS architecture_boundary_fault ON "${phase.table}"`,
        );
        await db.$executeRaw`DROP FUNCTION IF EXISTS architecture_boundary_fault()`;
      }
      await assertNoResidue(dto);
      checks.push(
        `real ${phase.label} failure rolls back the entire provisioning and preserves prior global state`,
      );
    }
    const zero = input(`boundary-zero-${suffix}`, 0);
    await assert.rejects(service.create(zero, current));
    await assertNoResidue(zero);
    checks.push(
      "maxUsers zero preserves the existing rejection and complete rollback after policy/audit writes",
    );
    const retry = input(`boundary-retry-${suffix}`);
    const created = await service.create(retry, current);
    assert.equal(created.policyRevision, 1);
    assert.equal(await db.tenant.count({ where: { slug: retry.slug } }), 1);
    assert.equal(
      await db.tenantMembership.count({
        where: { id: created.membershipId, tenantId: created.tenant.id },
      }),
      1,
    );
    assert.equal(await db.tenantSubscription.count(), 0);
    const [commercial] = await db.$queryRaw<
      Array<{ count: number }>
    >`SELECT COUNT(*)::int AS count FROM commercial_contracts`;
    assert.equal(commercial.count, 0);
    assert.equal(await db.authSession.count(), 0);
    checks.push(
      "retry after rollback creates exactly one complete tenant without commercial subscription or login session",
    );
    const legacy = await db.tenant.create({
      data: { name: "Legacy seed fixture", slug: `legacy-seed-${suffix}` },
    });
    const customDepartment = await db.department.create({
      data: { id: randomUUID(), tenantId: legacy.id, name: "Atendimento", active: false },
    });
    const roles = await runtime.$transaction((tx) => seedTenantRoles(tx, legacy.id));
    const metadata = { departmentIds: ["preserved-custom-department"], custom: "do not reset" };
    await db.role.update({ where: { id: roles.agent.id }, data: { metadata } });
    await initializeTenantOnboarding(db as never, legacy.id);
    await db.tenantOnboarding.update({
      where: { tenantId: legacy.id },
      data: { currentStep: 3, maxCompletedStep: 2 },
    });
    const state = await db.tenantOnboarding.findUniqueOrThrow({ where: { tenantId: legacy.id } });
    const again = await runtime.$transaction(async (tx) => {
      const r = await seedTenantRoles(tx, legacy.id);
      await initializeTenantOnboarding(tx, legacy.id);
      return r;
    });
    assert.deepEqual(
      Object.fromEntries(Object.entries(again).map(([key, role]) => [key, role.id])),
      Object.fromEntries(Object.entries(roles).map(([key, role]) => [key, role.id])),
    );
    assert.equal(
      await db.department.count({ where: { tenantId: legacy.id, name: "Atendimento" } }),
      1,
    );
    assert.equal(
      (await db.department.findUniqueOrThrow({ where: { id: customDepartment.id } })).active,
      true,
    );
    assert.deepEqual(
      (await db.role.findUniqueOrThrow({ where: { id: roles.agent.id } })).metadata,
      metadata,
    );
    const supervisor = await db.role.findUniqueOrThrow({ where: { id: roles.supervisor.id } });
    assert.deepEqual(supervisor.metadata, { departmentIds: [customDepartment.id] });
    for (const [key, expected] of [
      ["tenant_admin", TENANT_ADMIN_PERMISSIONS],
      ["supervisor", SUPERVISOR_PERMISSIONS],
      ["agent", AGENT_PERMISSIONS],
    ] as const) {
      const rows = await db.rolePermission.findMany({
        where: { roleId: roles[key].id },
        select: { permissionId: true },
      });
      assert.deepEqual(rows.map((row) => row.permissionId).sort(), [...expected].sort());
    }
    assert.deepEqual(
      await db.tenantOnboarding.findUniqueOrThrow({ where: { tenantId: legacy.id } }),
      state,
    );
    checks.push(
      "legacy adapter preserves custom department ID, profile metadata, exact permission catalogues and onboarding progress on re-execution",
    );
    const concurrent = input(`boundary-concurrent-${suffix}`);
    const results = await Promise.allSettled([
      service.create(concurrent, current),
      service.create(concurrent, current),
    ]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(await db.tenant.count({ where: { slug: concurrent.slug } }), 1);
    assert.equal(await db.user.count({ where: { email: concurrent.admin.email } }), 1);
    checks.push(
      "concurrent identical email/slug creates exactly one tenant and identity, without compensating deletion",
    );
    const actual = await db.user.findUniqueOrThrow({ where: { email: retry.admin.email } });
    const reference = await db.user.create({
      data: {
        email: "reference-" + suffix + "@architecture.invalid",
        name: actual.name,
        passwordHash: actual.passwordHash,
        status: "ACTIVE",
      },
    });
    const comparable = (record: typeof actual) =>
      Object.fromEntries(
        Object.entries(record).filter(
          ([key]) => !["id", "email", "createdAt", "updatedAt"].includes(key),
        ),
      );
    assert.deepEqual(comparable(actual), comparable(reference));
    assert.equal(actual.platformRole, "USER");
    assert.equal(actual.status, "ACTIVE");
    assert.equal(actual.createdAt.getTime(), actual.updatedAt.getTime());
    assert.equal(await compare(password, actual.passwordHash), true);
    const membershipBefore = await db.tenantMembership.count();
    const administrator = await db.tenantMembership.findUniqueOrThrow({
      where: { id: created.membershipId },
    });
    await assert.rejects(
      runtime.$transaction((tx) =>
        createInitialTenantAdministrator(
          { $queryRaw: tx.$queryRaw.bind(tx), tenantMembership: tx.tenantMembership },
          created.tenant.id,
          administrator.roleId,
          { email: actual.email, name: "Must not replace", passwordHash: "must-not-replace" },
        ),
      ),
      (error: unknown) =>
        error instanceof ConflictException &&
        (error.getResponse() as { code?: string; message?: string }).code ===
          "CONTROL_PROVISIONING_CONFLICT" &&
        (error.getResponse() as { message?: string }).message ===
          "O identificador ou e-mail já foi cadastrado. Atualize a consulta.",
    );
    assert.equal(await db.tenantMembership.count(), membershipBefore);
    assert.deepEqual(await db.user.findUniqueOrThrow({ where: { id: actual.id } }), actual);
    checks.push(
      "explicit identity INSERT preserves all persisted scalar defaults, USER authority, active status, credential and timestamp semantics; real raw duplicate preserves exact 409 code/message without replacing identity",
    );
    const sameEmail = "same-email-" + suffix + "@architecture.invalid";
    const distinctSlugs = await Promise.allSettled(
      ["first", "second"].map((tag) => {
        const dto = input("distinct-" + tag + "-" + suffix);
        dto.admin.email = sameEmail;
        return service.create(dto, current);
      }),
    );
    assert.equal(distinctSlugs.filter((result) => result.status === "fulfilled").length, 1);
    const rejected = distinctSlugs.find((result) => result.status === "rejected");
    assert.ok(rejected?.status === "rejected" && rejected.reason instanceof ConflictException);
    assert.equal(rejected.reason.getStatus(), 409);
    assert.ok(
      ["CONTROL_PROVISIONING_CONFLICT", "CONTROL_IDENTITY_ALREADY_EXISTS"].includes(
        (rejected.reason.getResponse() as { code: string }).code,
      ),
    );
    assert.equal(await db.user.count({ where: { email: sameEmail } }), 1);
    checks.push(
      "concurrent distinct slugs sharing email create one identity and tenant; loser retains a defined 409 conflict rather than 500",
    );
    const boundaries = await profile.verify();
    process.stdout.write(
      JSON.stringify({
        result: "CONTROL_PROVISIONING_DATABASE_PROFILE_PROOF_PASSED",
        boundaries,
        productionChanged: false,
        fullControlModuleCovered: false,
        injectedDatabaseFailures: phases.length,
        checks,
        externalMessagesSent: false,
        database: "trixus_test_architecture",
      }) + "\n",
    );
  } finally {
    await profile?.close();
    await db.$disconnect();
  }
}
void main().catch((error) => {
  process.stderr.write(
    `PROVISIONING_BOUNDARIES_ISOLATED_PROOF_FAILED: ${error instanceof Error ? error.message : "unknown"}\n`,
  );
  process.exitCode = 1;
});
