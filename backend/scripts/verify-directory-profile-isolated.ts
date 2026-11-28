import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PrismaClient } from "../src/generated/prisma";
import {
  assertDirectorySchema,
  directoryProfileStatements,
} from "../../scripts/architecture/directory-db-profile.mjs";

/** Administrative proof helper. Refuses every database except the explicitly isolated fixture. */
export async function prepareDirectoryProfileProof(admin: PrismaClient) {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  const resourceToken = process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN;
  assert.match(resourceToken ?? "", /^[0-9a-f]{48}$/);
  const [target] = await admin.$queryRaw<
    Array<{ database: string; resourceToken: string | null; server: string | null }>
  >`
    SELECT current_database() AS database,
      current_setting('trixus.architecture_disposable', true) AS "resourceToken",
      host(inet_server_addr()) AS server`;
  assert.equal(target.database, "trixus_test_architecture");
  assert.equal(target.resourceToken, resourceToken);
  assert.equal(target.server, "127.0.0.1");
  const schema = readFileSync(resolve(__dirname, "../prisma/schema.prisma"), "utf8");
  assertDirectorySchema(schema);
  const role = "trixus_directory_" + randomBytes(6).toString("hex");
  const password = randomBytes(32).toString("hex");
  const database = "trixus_test_architecture";
  const statements = directoryProfileStatements({ role, database });
  const apply = () =>
    admin.$transaction(
      async (tx) => {
        for (const statement of statements) await tx.$executeRawUnsafe(statement);
      },
      { timeout: 30_000 },
    );
  await admin.$executeRawUnsafe(
    `CREATE ROLE "${role}" LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${password}'`,
  );
  // A common PUBLIC default must be surfaced, never silently revoked by the generator.
  await assert.rejects(apply(), /CREATE\/TEMP/);
  await admin.$executeRawUnsafe(`REVOKE TEMP ON DATABASE "${database}" FROM PUBLIC`);
  await apply();
  await apply();
  url.username = role;
  url.password = password;
  const runtime = new PrismaClient({ datasourceUrl: url.toString() });
  await runtime.$connect();
  const checks = [
    "profile refuses PUBLIC TEMP and applies twice atomically after explicit disposable-only prerequisite",
    "runtime is a login role with no memberships, ownership or administrative options",
  ];
  return {
    databaseUrl: url.toString(),
    async verify() {
      try {
        const forbidden = [
          'SELECT "passwordHash" FROM users LIMIT 0',
          "SELECT email FROM users LIMIT 0",
          "SELECT phone FROM contacts LIMIT 0",
          "SELECT * FROM messages LIMIT 0",
          "SELECT * FROM commercial_contracts LIMIT 0",
          'SELECT * FROM "_prisma_migrations" LIMIT 0',
          "UPDATE users SET status = status WHERE false",
          "UPDATE tenants SET name = name WHERE false",
          "UPDATE roles SET name = name WHERE false",
          'UPDATE auth_sessions SET "revokedAt" = now() WHERE false',
          "UPDATE customer_portal_accesses SET active = false WHERE false",
          "UPDATE platform_settings SET value = '{}'::jsonb WHERE false",
          "UPDATE tenant_subscriptions SET status = status WHERE false",
          "UPDATE contacts SET name = name WHERE false",
          'UPDATE customers SET "tenantId" = "tenantId" WHERE false',
          "UPDATE customers SET id = id WHERE false",
          'UPDATE customer_branches SET "customerId" = "customerId" WHERE false',
          "DELETE FROM customers WHERE false",
          "TRUNCATE customers",
          "CREATE TABLE public.architecture_forbidden(id integer)",
          "CREATE TEMP TABLE architecture_forbidden(id integer)",
          "CREATE SCHEMA architecture_forbidden",
          "CREATE FUNCTION public.architecture_forbidden() RETURNS integer LANGUAGE sql AS $$ SELECT 1 $$",
          "ALTER TABLE customers ADD COLUMN architecture_forbidden integer",
          "CREATE ROLE architecture_forbidden",
          "SET ROLE postgres",
        ];
        for (const sql of forbidden)
          await assert.rejects(
            runtime.$queryRawUnsafe(sql),
            (error: unknown) => {
              const e = error as { meta?: { code?: string } };
              return e.meta?.code === "42501";
            },
            `Expected privilege denial: ${sql}`,
          );
        checks.push(
          `${forbidden.length} forbidden reads/writes/DDL/role escalation attempts rejected with SQLSTATE 42501`,
        );
        const tenant = await admin.tenant.findFirstOrThrow();
        const customer = await admin.customer.create({
          data: { tenantId: tenant.id, name: "Before denied transaction" },
        });
        await assert.rejects(
          runtime.$transaction(async (tx) => {
            await tx.customer.update({
              where: { id: customer.id },
              data: { name: "Must roll back" },
            });
            await tx.$executeRaw`UPDATE users SET status = status WHERE false`;
          }),
        );
        assert.equal(
          (await admin.customer.findUniqueOrThrow({ where: { id: customer.id } })).name,
          "Before denied transaction",
        );
        checks.push("denied cross-domain write rolls back a preceding permitted registry write");
        await admin.$executeRaw`CREATE TABLE architecture_future_table(id integer)`;
        await admin.$executeRaw`CREATE SEQUENCE architecture_ungranted_sequence`;
        await assert.rejects(
          runtime.$queryRaw`SELECT * FROM architecture_future_table`,
          (error: unknown) => (error as { meta?: { code?: string } }).meta?.code === "42501",
        );
        await assert.rejects(
          runtime.$queryRaw`SELECT nextval('architecture_ungranted_sequence')`,
          (error: unknown) => (error as { meta?: { code?: string } }).meta?.code === "42501",
        );
        await apply();
        checks.push(
          "new migration-owned table and sequence do not acquire runtime permissions implicitly",
        );
        await admin.$executeRaw`CREATE FUNCTION architecture_definer_probe() RETURNS integer LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$`;
        await assert.rejects(apply(), /SECURITY DEFINER/);
        await admin.$executeRaw`REVOKE ALL ON FUNCTION architecture_definer_probe() FROM PUBLIC`;
        await assert.rejects(
          runtime.$queryRaw`SELECT architecture_definer_probe()`,
          (error: unknown) => (error as { meta?: { code?: string } }).meta?.code === "42501",
        );
        await apply();
        checks.push(
          "unreviewed PUBLIC SECURITY DEFINER execution blocks preparation; restricted runtime cannot execute it",
        );
        await admin.$executeRawUnsafe(`GRANT UPDATE ("tenantId") ON customers TO "${role}"`);
        await assert.rejects(apply(), /unexpected (column|relation)/);
        await admin.$executeRawUnsafe(`REVOKE UPDATE ("tenantId") ON customers FROM "${role}"`);
        await admin.$executeRaw`GRANT SELECT ON users TO PUBLIC`;
        await assert.rejects(apply(), /unexpected (column|relation)/);
        await admin.$executeRaw`REVOKE SELECT ON users FROM PUBLIC`;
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
        await admin.$executeRawUnsafe(`GRANT SELECT ON customers TO "${role}"`);
        await assert.rejects(apply(), /unexpected relation/);
        await admin.$executeRawUnsafe(`REVOKE SELECT ON customers FROM "${role}"`);
        await admin.$executeRaw`GRANT SELECT ON customers TO PUBLIC`;
        await assert.rejects(apply(), /unexpected relation/);
        await admin.$executeRaw`REVOKE SELECT ON customers FROM PUBLIC`;
        await admin.$executeRaw`ALTER TABLE customers ADD COLUMN architecture_future_secret text`;
        await assert.rejects(
          runtime.$queryRaw`SELECT architecture_future_secret FROM customers LIMIT 0`,
          (error: unknown) => (error as { meta?: { code?: string } }).meta?.code === "42501",
        );
        await admin.$executeRaw`ALTER TABLE customers DROP COLUMN architecture_future_secret`;
        await admin.$executeRaw`CREATE SCHEMA pgx_probe`;
        await admin.$executeRaw`CREATE TABLE pgx_probe.secret(id integer)`;
        await admin.$executeRawUnsafe(`GRANT CREATE ON SCHEMA pgx_probe TO "${role}"`);
        await assert.rejects(apply(), /schema CREATE/);
        await admin.$executeRawUnsafe(`REVOKE CREATE ON SCHEMA pgx_probe FROM "${role}"`);
        await admin.$executeRawUnsafe(`GRANT SELECT (id) ON pgx_probe.secret TO "${role}"`);
        await assert.rejects(apply(), /unexpected column/);
        await admin.$executeRawUnsafe(`REVOKE SELECT (id) ON pgx_probe.secret FROM "${role}"`);
        await admin.$executeRaw`CREATE FUNCTION pgx_probe.definer() RETURNS integer LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$`;
        await assert.rejects(apply(), /SECURITY DEFINER/);
        await admin.$executeRaw`REVOKE ALL ON FUNCTION pgx_probe.definer() FROM PUBLIC`;
        checks.push(
          "broad role/PUBLIC table grants and future columns are denied; pgx-prefixed user schemas are audited literally",
        );
        await apply();
        checks.push(
          "column overgrant, PUBLIC read, SET ROLE membership and future default grants are all detected and rejected",
        );
        return {
          result: "DIRECTORY_DATABASE_PROFILE_PROOF_PASSED",
          tables: 21,
          negativeStatements: forbidden.length,
          checks,
          productionChanged: false,
          sqlTenantIsolationClaimed: false,
        };
      } finally {
        await runtime.$disconnect();
      }
    },
    async close() {
      await runtime.$disconnect();
    },
  };
}
