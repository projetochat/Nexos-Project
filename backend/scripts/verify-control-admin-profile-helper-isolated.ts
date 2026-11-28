import { verifyRealtimeProducerCapabilities } from "./verify-realtime-producer-profile-helper-isolated";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PrismaClient } from "../src/generated/prisma";
import {
  assertControlAdminSchema,
  controlAdminProfile,
  controlAdminProfileStatements,
} from "../../scripts/architecture/control-admin-db-profile.mjs";

/** Fixture-only administrator. Never accepts current credentials or arbitrary databases. */
export async function prepareControlAdminProfileProof(admin: PrismaClient) {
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
  assertControlAdminSchema(readFileSync(resolve(__dirname, "../prisma/schema.prisma"), "utf8"));
  const database = "trixus_test_architecture";
  const role = "trixus_control_admin_runtime_" + randomBytes(6).toString("hex");
  const password = randomBytes(32).toString("hex");
  const sql = controlAdminProfileStatements({
    role,
    database,
    acknowledgeControlAuthority: true,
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
        'SELECT "passwordHash" FROM users LIMIT 0',
        'SELECT "createdAt" FROM users LIMIT 0',
        "SELECT * FROM auth_sessions LIMIT 0",
        "SELECT * FROM impersonation_sessions LIMIT 0",
        "SELECT * FROM customers LIMIT 0",
        "SELECT * FROM contacts LIMIT 0",
        "SELECT * FROM messages LIMIT 0",
        "SELECT * FROM tickets LIMIT 0",
        'UPDATE tenant_subscriptions SET "createdByUserId"="createdByUserId" WHERE false',
        "SELECT * FROM commercial_contracts LIMIT 0",
        'SELECT "objectKey" FROM ticket_attachments LIMIT 0',
        "SELECT credential_ciphertext FROM ai_connections LIMIT 0",
        'UPDATE product_membership_access SET "createdByUserId"="createdByUserId" WHERE false',
        "UPDATE product_connection_access SET active=false WHERE false",
        "UPDATE messaging_connections SET status=status WHERE false",
        "UPDATE catalog_products SET id=id WHERE false",
        "UPDATE customers SET name=name WHERE false",
        "UPDATE contacts SET active=false WHERE false",
        'UPDATE auth_sessions SET "revokedAt"=now() WHERE false',
        "UPDATE impersonation_sessions SET status=status WHERE false",
        'SELECT * FROM "_prisma_migrations" LIMIT 0',
        "UPDATE users SET \"passwordHash\" = 'x' WHERE false",
        "UPDATE users SET email = email WHERE false",
        "UPDATE users SET status = status WHERE false",
        'UPDATE users SET "platformRole" = "platformRole" WHERE false',
        "INSERT INTO users (id,email,name,\"passwordHash\",\"platformRole\",\"updatedAt\") SELECT id,email,'x','x','ADMIN',now() FROM users WHERE false",
        'UPDATE tenant_memberships SET "roleId" = "roleId" WHERE false',
        "UPDATE roles SET metadata = metadata WHERE false",
        "UPDATE permissions SET description = description WHERE false",
        'UPDATE role_permissions SET "permissionId" = "permissionId" WHERE false',
        'UPDATE tenants SET "slug" = "slug" WHERE false',
        "UPDATE tenant_onboarding_states SET status = status WHERE false",
        "UPDATE platform_audit_logs SET action = action WHERE false",
        "DELETE FROM users WHERE false",
        "TRUNCATE tenants",
        "DELETE FROM roles WHERE false",
        "DELETE FROM platform_settings WHERE false",
        "DELETE FROM platform_audit_logs WHERE false",
        "TRUNCATE role_permissions",
        "CREATE TABLE public.architecture_forbidden(id integer)",
        "CREATE TEMP TABLE architecture_forbidden(id integer)",
        "CREATE SCHEMA architecture_forbidden",
        "CREATE FUNCTION public.architecture_forbidden() RETURNS integer LANGUAGE sql AS $$ SELECT 1 $$",
        "ALTER TABLE tenants ADD COLUMN architecture_forbidden integer",
        "CREATE ROLE architecture_forbidden",
        "SET ROLE postgres",
      ];
      for (const statement of forbidden)
        await assert.rejects(
          runtime.$queryRawUnsafe(statement),
          denied,
          `Expected SQLSTATE 42501: ${statement}`,
        );
      const checks = [
        "preflight rejects PUBLIC TEMP and applies twice atomically for a dedicated login without ownership, memberships or administrative capabilities",
        `${forbidden.length} SQL reads, writes, deletes, DDL and role escalation attempts rejected with 42501`,
      ];
      // These successful direct statements expose residual authority rather than claiming SQL isolation.
      const tenant = await admin.tenant.create({
        data: { name: "Residual capability", slug: "residual-" + randomUUID() },
      });
      const roleRow = await admin.role.create({
        data: {
          tenantId: tenant.id,
          key: "residual",
          name: "Residual",
          permissions: { create: { permissionId: "contacts.read" } },
        },
      });
      await runtime.$executeRaw`DELETE FROM role_permissions WHERE "roleId"=${roleRow.id}`;
      assert.equal(await admin.rolePermission.count({ where: { roleId: roleRow.id } }), 0);
      await runtime.$executeRaw`UPDATE tenants SET "updatedAt"=TIMESTAMP '2000-01-01' WHERE id=${tenant.id}`;
      assert.equal(
        (
          await admin.tenant.findUniqueOrThrow({ where: { id: tenant.id } })
        ).updatedAt.toISOString(),
        "2000-01-01T00:00:00.000Z",
      );
      await runtime.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM tenants WHERE id=${tenant.id} FOR UPDATE`;
        await assert.rejects(
          admin.$queryRaw`SELECT id FROM tenants WHERE id=${tenant.id} FOR UPDATE NOWAIT`,
          (error: unknown) => (error as { meta?: { code?: string } }).meta?.code === "55P03",
        );
      });
      await admin.$queryRaw`SELECT id FROM tenants WHERE id=${tenant.id} FOR UPDATE NOWAIT`;
      checks.push(
        "global role-permission DELETE and unscoped tenant writes remain real capabilities; lifecycle lock lasts until commit",
      );
      const before = (await admin.tenant.findUniqueOrThrow({ where: { id: tenant.id } })).updatedAt;
      await assert.rejects(
        runtime.$transaction(async (tx) => {
          await tx.$executeRaw`UPDATE tenants SET "updatedAt"=TIMESTAMP '2001-01-01' WHERE id=${tenant.id}`;
          await tx.$executeRaw`UPDATE users SET status=status WHERE false`;
        }),
        denied,
      );
      assert.equal(
        (
          await admin.tenant.findUniqueOrThrow({ where: { id: tenant.id } })
        ).updatedAt.toISOString(),
        before.toISOString(),
      );
      checks.push(
        "forbidden credential-domain write rolls back preceding permitted timestamp change",
      );
      await admin.$executeRaw`CREATE TABLE architecture_bootstrap_future(id integer)`;
      await admin.$executeRaw`CREATE SEQUENCE architecture_bootstrap_sequence`;
      await assert.rejects(runtime.$queryRaw`SELECT * FROM architecture_bootstrap_future`, denied);
      await assert.rejects(
        runtime.$queryRaw`SELECT nextval('architecture_bootstrap_sequence')`,
        denied,
      );
      await admin.$executeRaw`ALTER TABLE users ADD COLUMN architecture_future_secret text`;
      await assert.rejects(
        runtime.$queryRaw`SELECT architecture_future_secret FROM users LIMIT 0`,
        denied,
      );
      await admin.$executeRaw`ALTER TABLE users DROP COLUMN architecture_future_secret`;
      await apply();
      await admin.$executeRawUnsafe(`GRANT DELETE ON commercial_contracts TO "${role}"`);
      await assert.rejects(apply(), /unexpected relation/);
      await admin.$executeRawUnsafe(`REVOKE DELETE ON commercial_contracts FROM "${role}"`);
      await admin.$executeRawUnsafe(`GRANT DELETE ON public.role_permissions TO PUBLIC`);
      // Even an expected runtime DELETE must not silently mask PUBLIC authority over every role.
      await assert.rejects(apply(), /PUBLIC relation privileges/);
      await admin.$executeRawUnsafe(`REVOKE DELETE ON public.role_permissions FROM PUBLIC`);
      await admin.$executeRawUnsafe(`GRANT SELECT ON users TO "${role}"`);
      await assert.rejects(apply(), /unexpected relation/);
      await admin.$executeRawUnsafe(`REVOKE SELECT ON users FROM "${role}"`);
      await admin.$executeRawUnsafe(`GRANT UPDATE ("passwordHash") ON users TO "${role}"`);
      await assert.rejects(apply(), /unexpected column/);
      await admin.$executeRawUnsafe(`REVOKE UPDATE ("passwordHash") ON users FROM "${role}"`);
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
      await admin.$executeRaw`CREATE FUNCTION architecture_bootstrap_definer() RETURNS integer LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$`;
      await assert.rejects(apply(), /SECURITY DEFINER/);
      await admin.$executeRaw`REVOKE ALL ON FUNCTION architecture_bootstrap_definer() FROM PUBLIC`;
      await assert.rejects(runtime.$queryRaw`SELECT architecture_bootstrap_definer()`, denied);
      await apply();
      checks.push(
        "unexpected table DELETE, PUBLIC DELETE, broad reads, sensitive column writes, role membership, future grants and executable SECURITY DEFINER rejected; future objects stay ungranted",
      );
      return {
        tables: controlAdminProfile.tables.length,
        negativeStatements: forbidden.length,
        producerLedgerEnqueue: true,
        subscriberFixtureIsCutoverEvidence: false,
        globalRolePermissionDeletePossible: true,
        tenantTimestampWritePossible: true,
        activationApproved: false,
        sqlTenantIsolationClaimed: false,
        fullControlModuleCovered: false,
        coverageScope:
          "30 exercised route shapes; remaining extracted administrative operations require functional acceptance",
        checks,
      };
    },
    async close() {
      await runtime.$disconnect();
    },
  };
}
