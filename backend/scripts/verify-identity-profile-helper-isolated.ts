import { verifyRealtimeProducerCapabilities } from "./verify-realtime-producer-profile-helper-isolated";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PrismaClient } from "../src/generated/prisma";
import {
  assertIdentitySchema,
  identityProfile,
  identityProfileStatements,
} from "../../scripts/architecture/identity-db-profile.mjs";

/** Fixture-only administrator. Never accepts current credentials or arbitrary databases. */
export async function prepareIdentityProfileProof(admin: PrismaClient) {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  const marker = process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN;
  assert.match(marker ?? "", /^[0-9a-f]{48}$/);
  const [target] = await admin.$queryRaw<
    Array<{ database: string; marker: string | null; server: string | null }>
  >`
    SELECT current_database() AS database,
      current_setting('trixus.architecture_disposable', true) AS marker,
      host(inet_server_addr()) AS server`;
  assert.equal(target.database, "trixus_test_architecture");
  assert.equal(target.marker, marker);
  assert.equal(target.server, "127.0.0.1");
  assertIdentitySchema(readFileSync(resolve(__dirname, "../prisma/schema.prisma"), "utf8"));
  const database = "trixus_test_architecture";
  const role = "trixus_identity_runtime_" + randomBytes(6).toString("hex");
  const password = randomBytes(32).toString("hex");
  const sql = identityProfileStatements({
    role,
    database,
    acknowledgeIdentityAuthority: true,
  });
  const apply = () =>
    admin.$transaction(
      async (tx) => {
        for (const statement of sql) await tx.$executeRawUnsafe(statement);
      },
      { timeout: 30_000 },
    );
  await admin.$executeRawUnsafe(
    `CREATE ROLE "${role}" LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${password}'`,
  );
  await assert.rejects(apply(), /CREATE\/TEMP/);
  await admin.$executeRawUnsafe(`REVOKE TEMP ON DATABASE "${database}" FROM PUBLIC`);
  await apply();
  await apply();
  url.username = role;
  url.password = password;
  const runtime = new PrismaClient({ datasourceUrl: url.toString() });
  await runtime.$connect();
  const denied = (error: unknown) => (error as { meta?: { code?: string } }).meta?.code === "42501";
  return {
    runtime,
    databaseUrl: url.toString(),
    async verify() {
      await verifyRealtimeProducerCapabilities(admin, runtime);
      const forbidden = [
        "UPDATE processor_subscriber_checkpoints SET state=state WHERE false",
        "UPDATE processor_event_deliveries SET status=status WHERE false",
        'SELECT "processingToken" FROM processor_event_deliveries LIMIT 0',
        "SELECT checksum FROM processor_inbox_receipts LIMIT 0",
        'UPDATE users SET "createdAt"="createdAt" WHERE false',
        "SELECT credential FROM task_smtp_accounts LIMIT 0",
        "SELECT credential_ciphertext FROM ai_connections LIMIT 0",
        'UPDATE users SET "platformRole"="platformRole" WHERE false',
        "UPDATE users SET id=id WHERE false",
        "TRUNCATE users",
        "DELETE FROM auth_sessions WHERE false",
        "DELETE FROM password_reset_tokens WHERE false",
        "TRUNCATE user_invitations",
        "UPDATE tenants SET name=name WHERE false",
        "UPDATE tenants SET status=status WHERE false",
        "UPDATE tenants SET \"featureOverrides\"='{}'::jsonb WHERE false",
        'INSERT INTO tenants (id,name,slug,"updatedAt") SELECT id,name,slug,now() FROM tenants WHERE false',
        "UPDATE platform_settings SET value='{}'::jsonb WHERE false",
        "UPDATE tenant_subscriptions SET status=status WHERE false",
        "UPDATE plans SET name=name WHERE false",
        "UPDATE roles SET key=key WHERE false",
        'UPDATE roles SET "tenantId"="tenantId" WHERE false',
        'UPDATE role_permissions SET "permissionId"="permissionId" WHERE false',
        'UPDATE role_permissions SET "roleId"="roleId" WHERE false',
        "UPDATE departments SET active=false WHERE false",
        "UPDATE customers SET document=document WHERE false",
        "UPDATE customer_branches SET status=status WHERE false",
        "UPDATE customer_departments SET active=false WHERE false",
        "UPDATE contacts SET email=email WHERE false",
        'UPDATE contacts SET "customerId"="customerId" WHERE false',
        "UPDATE customer_portal_accesses SET login=login WHERE false",
        'UPDATE customer_portal_accesses SET "accessProfile"="accessProfile" WHERE false',
        'UPDATE user_invitations SET "tenantId"="tenantId" WHERE false',
        "UPDATE outbox_events SET status=status WHERE false",
        "DELETE FROM outbox_events WHERE false",
        "SELECT * FROM messages LIMIT 0",
        "SELECT * FROM tickets LIMIT 0",
        "SELECT * FROM commercial_contracts LIMIT 0",
        "SELECT * FROM catalog_products LIMIT 0",
        "SELECT * FROM messaging_connections LIMIT 0",
        "UPDATE permissions SET description=description WHERE false",
        "SELECT * FROM login_metric_events LIMIT 0",
        'SELECT * FROM "_prisma_migrations" LIMIT 0',
        'UPDATE product_membership_access SET "createdByUserId"="createdByUserId" WHERE false',
        "TRUNCATE department_memberships",
        "CREATE TABLE public.identity_forbidden(id integer)",
        "CREATE TEMP TABLE identity_forbidden(id integer)",
        "CREATE SCHEMA identity_forbidden",
        "CREATE FUNCTION public.identity_forbidden() RETURNS integer LANGUAGE sql AS $$ SELECT 1 $$",
        "ALTER TABLE users ADD COLUMN identity_forbidden integer",
        "CREATE ROLE identity_forbidden",
        "SET ROLE postgres",
      ];
      for (const sql of forbidden)
        await assert.rejects(runtime.$queryRawUnsafe(sql), denied, `Expected 42501: ${sql}`);
      const checks = [
        "preflight rejects PUBLIC TEMP and applies twice for dedicated login with no ownership/memberships/admin powers",
        `${forbidden.length} forbidden reads/writes/DDL/escalation attempts rejected with 42501`,
      ];
      // Expose unavoidable current default INSERT authority; never call this lock/tenant-limited.
      const user = await runtime.user.create({
        data: {
          email: "residual-" + randomUUID() + "@architecture.invalid",
          name: "Residual fixture",
          passwordHash: "not-a-login-credential",
          platformRole: "ADMIN",
        },
      });
      assert.equal(user.platformRole, "ADMIN");
      const tenant = await admin.tenant.findFirstOrThrow();
      const roleRow = await admin.role.findFirstOrThrow({ where: { tenantId: tenant.id } });
      const department = await admin.department.findFirstOrThrow({
        where: { tenantId: tenant.id },
      });
      const member = await admin.tenantMembership.create({
        data: { tenantId: tenant.id, userId: user.id, roleId: roleRow.id },
      });
      await admin.departmentMembership.create({
        data: { tenantId: tenant.id, membershipId: member.id, departmentId: department.id },
      });
      await runtime.$executeRaw`DELETE FROM department_memberships WHERE "membershipId"=${member.id}`;
      assert.equal(
        await admin.departmentMembership.count({ where: { membershipId: member.id } }),
        0,
      );
      const outbox = await admin.outboxEvent.create({
        data: {
          tenantId: tenant.id,
          type: "IDENTITY_PROFILE_OTHER_TYPE",
          aggregateId: randomUUID(),
          payload: { sentinel: "synthetic-other-type" },
        },
      });
      const read = await runtime.outboxEvent.findUniqueOrThrow({ where: { id: outbox.id } });
      assert.deepEqual(read.payload, { sentinel: "synthetic-other-type" });
      checks.push(
        "residual new-user platformRole INSERT, unscoped department DELETE and other-type outbox payload reads are real capabilities; activation remains unapproved",
      );
      const tokenId = randomUUID();
      await assert.rejects(
        runtime.$transaction(async (tx) => {
          await tx.passwordResetToken.create({
            data: {
              id: tokenId,
              userId: user.id,
              tokenHash: randomBytes(32).toString("hex"),
              expiresAt: new Date(Date.now() + 60_000),
            },
          });
          await tx.$executeRaw`UPDATE platform_settings SET value='{}'::jsonb WHERE false`;
        }),
        denied,
      );
      assert.equal(await admin.passwordResetToken.count({ where: { id: tokenId } }), 0);
      checks.push("forbidden control write rolls back prior permitted reset-token insert");
      await admin.$executeRaw`CREATE TABLE identity_profile_future(id integer)`;
      await admin.$executeRaw`CREATE SEQUENCE identity_profile_sequence`;
      await assert.rejects(runtime.$queryRaw`SELECT * FROM identity_profile_future`, denied);
      await assert.rejects(runtime.$queryRaw`SELECT nextval('identity_profile_sequence')`, denied);
      await admin.$executeRaw`ALTER TABLE users ADD COLUMN identity_future_secret text`;
      await assert.rejects(
        runtime.$queryRaw`SELECT identity_future_secret FROM users LIMIT 0`,
        denied,
      );
      await admin.$executeRaw`ALTER TABLE users DROP COLUMN identity_future_secret`;
      await apply();
      await admin.$executeRawUnsafe(`GRANT UPDATE ("platformRole") ON users TO "${role}"`);
      await assert.rejects(apply(), /unexpected column/);
      await admin.$executeRawUnsafe(`REVOKE UPDATE ("platformRole") ON users FROM "${role}"`);
      await admin.$executeRawUnsafe(`GRANT DELETE ON auth_sessions TO "${role}"`);
      await assert.rejects(apply(), /unexpected relation/);
      await admin.$executeRawUnsafe(`REVOKE DELETE ON auth_sessions FROM "${role}"`);
      await admin.$executeRaw`GRANT DELETE ON department_memberships TO PUBLIC`;
      await assert.rejects(apply(), /PUBLIC relation privileges/);
      await admin.$executeRaw`REVOKE DELETE ON department_memberships FROM PUBLIC`;
      await admin.$executeRawUnsafe(`GRANT postgres TO "${role}"`);
      await assert.rejects(apply(), /membership/);
      await admin.$executeRawUnsafe(`REVOKE postgres FROM "${role}"`);
      await admin.$executeRawUnsafe(
        `ALTER DEFAULT PRIVILEGES FOR ROLE postgres GRANT SELECT ON TABLES TO "${role}"`,
      );
      await assert.rejects(apply(), /default grants/);
      await admin.$executeRawUnsafe(
        `ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE SELECT ON TABLES FROM "${role}"`,
      );
      await admin.$executeRaw`CREATE FUNCTION identity_profile_definer() RETURNS integer LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$`;
      await assert.rejects(apply(), /SECURITY DEFINER/);
      await admin.$executeRaw`REVOKE ALL ON FUNCTION identity_profile_definer() FROM PUBLIC`;
      await assert.rejects(runtime.$queryRaw`SELECT identity_profile_definer()`, denied);
      await apply();
      checks.push(
        "overgrants, PUBLIC DELETE, role membership, unsafe defaults and executable SECURITY DEFINER rejected; future objects remain ungranted",
      );
      return {
        tables: identityProfile.tables.length,
        negativeStatements: forbidden.length,
        producerLedgerEnqueue: true,
        subscriberFixtureIsCutoverEvidence: false,
        newPrivilegedIdentityInsertPossible: true,
        globalDepartmentMembershipDeletePossible: true,
        outboxOtherTypeReadPossible: true,
        activationApproved: false,
        sqlTenantIsolationClaimed: false,
        checks,
      };
    },
    async close() {
      await runtime.$disconnect();
    },
  };
}
