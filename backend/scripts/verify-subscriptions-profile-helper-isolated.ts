import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PrismaClient } from "../src/generated/prisma";
import {
  assertSubscriptionsSchema,
  subscriptionsProfileStatements,
} from "../../scripts/architecture/subscriptions-db-profile.mjs";

/** Never accepts a current database: loopback, exact fixture name and random resource marker. */
export async function prepareSubscriptionsProfileProof(admin: PrismaClient) {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  const token = process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN;
  assert.match(token ?? "", /^[0-9a-f]{48}$/);
  const [target] = await admin.$queryRaw<
    Array<{ database: string; marker: string | null; server: string | null }>
  >`SELECT current_database() AS database,
    current_setting('trixus.architecture_disposable', true) AS marker,
    host(inet_server_addr()) AS server`;
  assert.equal(target.database, "trixus_test_architecture");
  assert.equal(target.marker, token);
  assert.equal(target.server, "127.0.0.1");
  assertSubscriptionsSchema(readFileSync(resolve(__dirname, "../prisma/schema.prisma"), "utf8"));
  const role = "trixus_subscriptions_" + randomBytes(6).toString("hex");
  const password = randomBytes(32).toString("hex");
  const database = "trixus_test_architecture";
  const statements = subscriptionsProfileStatements({
    role,
    database,
    acceptCustomerTimestampWrite: true,
  });
  const apply = () =>
    admin.$transaction(
      async (tx) => {
        for (const sql of statements) await tx.$executeRawUnsafe(sql);
      },
      { timeout: 30_000 },
    );
  await admin.$executeRawUnsafe(
    `CREATE ROLE "${role}" LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${password}'`,
  );
  // Only the disposable fixture is administratively hardened; the generator never changes PUBLIC.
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
      const forbidden = [
        'SELECT "passwordHash" FROM users LIMIT 0',
        "SELECT email FROM users LIMIT 0",
        "SELECT phone FROM contacts LIMIT 0",
        "SELECT notes FROM customers LIMIT 0",
        "SELECT * FROM messages LIMIT 0",
        "SELECT * FROM tickets LIMIT 0",
        "SELECT * FROM commercial_audit_logs LIMIT 0",
        'SELECT * FROM "_prisma_migrations" LIMIT 0',
        "UPDATE users SET status = status WHERE false",
        "UPDATE tenants SET name = name WHERE false",
        "UPDATE roles SET name = name WHERE false",
        'UPDATE auth_sessions SET "revokedAt" = now() WHERE false',
        "UPDATE customer_portal_accesses SET active = false WHERE false",
        "UPDATE platform_settings SET value = '{}'::jsonb WHERE false",
        "UPDATE tenant_subscriptions SET status = status WHERE false",
        "UPDATE contacts SET name = name WHERE false",
        "UPDATE customers SET name = name WHERE false",
        'UPDATE customers SET "tenantId" = "tenantId" WHERE false',
        "UPDATE customers SET id = id WHERE false",
        'INSERT INTO customers (id,"tenantId",name,"updatedAt") SELECT id,"tenantId",name,now() FROM customers WHERE false',
        "DELETE FROM customers WHERE false",
        'UPDATE commercial_products SET "ownerTenantId" = "ownerTenantId" WHERE false',
        "UPDATE commercial_plans SET id = id WHERE false",
        'UPDATE commercial_contracts SET "ownerTenantId" = "ownerTenantId" WHERE false',
        'UPDATE commercial_invoices SET "totalCents" = "totalCents" WHERE false',
        'UPDATE commercial_invoices SET "contractRevision" = "contractRevision" WHERE false',
        "UPDATE commercial_plan_versions SET number = number WHERE false",
        "UPDATE commercial_contract_history SET number = number WHERE false",
        "UPDATE commercial_invoice_history SET number = number WHERE false",
        "UPDATE commercial_operations SET fingerprint = fingerprint WHERE false",
        "UPDATE commercial_audit_logs SET reason = reason WHERE false",
        "UPDATE commercial_invoice_counters SET year = year WHERE false",
        "DELETE FROM commercial_products WHERE false",
        "DELETE FROM commercial_contract_history WHERE false",
        "TRUNCATE commercial_products",
        "CREATE TABLE public.architecture_forbidden(id integer)",
        "CREATE TEMP TABLE architecture_forbidden(id integer)",
        "CREATE SCHEMA architecture_forbidden",
        "CREATE FUNCTION public.architecture_forbidden() RETURNS integer LANGUAGE sql AS $$ SELECT 1 $$",
        "ALTER TABLE commercial_products ADD COLUMN architecture_forbidden integer",
        "CREATE ROLE architecture_forbidden",
        "SET ROLE postgres",
      ];
      for (const sql of forbidden)
        await assert.rejects(
          runtime.$queryRawUnsafe(sql),
          denied,
          `Expected SQLSTATE 42501: ${sql}`,
        );
      const checks = [
        "preflight rejects PUBLIC TEMP; dedicated non-owner login with no memberships applies twice atomically",
        `${forbidden.length} forbidden reads/writes/history changes/DDL/escalations fail with SQLSTATE 42501`,
      ];
      const tenant = await admin.tenant.findFirstOrThrow();
      const customer = await admin.customer.create({
        data: { tenantId: tenant.id, name: "Lock probe" },
      });
      // Show the precise residual capability: this is NOT a lock-only grant.
      await runtime.$executeRaw`UPDATE customers SET "updatedAt" = TIMESTAMP '2000-01-01' WHERE id = ${customer.id}`;
      assert.equal(
        (
          await admin.customer.findUniqueOrThrow({ where: { id: customer.id } })
        ).updatedAt.toISOString(),
        "2000-01-01T00:00:00.000Z",
      );
      await admin.$executeRawUnsafe(`REVOKE UPDATE ("updatedAt") ON customers FROM "${role}"`);
      await assert.rejects(
        runtime.$queryRaw`SELECT id,name FROM customers WHERE id=${customer.id} FOR SHARE`,
        denied,
      );
      await apply();
      await runtime.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id,name FROM customers WHERE id=${customer.id} FOR SHARE`;
        await assert.rejects(
          admin.$queryRaw`SELECT id FROM customers WHERE id=${customer.id} FOR UPDATE NOWAIT`,
          (error: unknown) => (error as { meta?: { code?: string } }).meta?.code === "55P03",
        );
      });
      await admin.$queryRaw`SELECT id FROM customers WHERE id=${customer.id} FOR UPDATE NOWAIT`;
      checks.push(
        "restricted runtime keeps the customer lock until transaction completion; concurrent writer receives SQLSTATE 55P03 and succeeds after release",
      );
      checks.push(
        "unchanged FOR SHARE requires UPDATE capability; residual timestamp write demonstrated and explicit acknowledgement required before preparation",
      );
      const id = randomUUID();
      await assert.rejects(
        runtime.$transaction(async (tx) => {
          await tx.$executeRaw`INSERT INTO commercial_products (id,"ownerTenantId",code,name,description,items,"updatedAt") VALUES (${id},${tenant.id},${id},'Rollback','Synthetic','[]'::jsonb,NOW())`;
          await tx.$executeRaw`UPDATE tenants SET name=name WHERE false`;
        }),
        denied,
      );
      assert.equal(await admin.commercialProduct.count({ where: { id } }), 0);
      checks.push("forbidden cross-domain write rolls back an earlier permitted commercial insert");
      await admin.$executeRaw`CREATE TABLE architecture_subscriptions_future(id integer)`;
      await admin.$executeRaw`CREATE SEQUENCE architecture_subscriptions_sequence`;
      await assert.rejects(
        runtime.$queryRaw`SELECT * FROM architecture_subscriptions_future`,
        denied,
      );
      await assert.rejects(
        runtime.$queryRaw`SELECT nextval('architecture_subscriptions_sequence')`,
        denied,
      );
      await admin.$executeRaw`ALTER TABLE commercial_products ADD COLUMN architecture_future_secret text`;
      await assert.rejects(
        runtime.$queryRaw`SELECT architecture_future_secret FROM commercial_products LIMIT 0`,
        denied,
      );
      await admin.$executeRaw`ALTER TABLE commercial_products DROP COLUMN architecture_future_secret`;
      await apply();
      checks.push("new tables, sequences and future columns do not acquire privileges implicitly");
      await admin.$executeRawUnsafe(`GRANT UPDATE (name) ON customers TO "${role}"`);
      await assert.rejects(apply(), /unexpected column/);
      await admin.$executeRawUnsafe(`REVOKE UPDATE (name) ON customers FROM "${role}"`);
      await admin.$executeRaw`GRANT SELECT ON users TO PUBLIC`;
      await assert.rejects(apply(), /unexpected relation/);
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
      await admin.$executeRaw`CREATE FUNCTION architecture_subscriptions_definer() RETURNS integer LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$`;
      await assert.rejects(apply(), /SECURITY DEFINER/);
      await admin.$executeRaw`REVOKE ALL ON FUNCTION architecture_subscriptions_definer() FROM PUBLIC`;
      await assert.rejects(runtime.$queryRaw`SELECT architecture_subscriptions_definer()`, denied);
      await apply();
      checks.push(
        "preflight detects overgrants, PUBLIC table reads, role membership, unsafe default grants and executable SECURITY DEFINER",
      );
      return {
        tables: 27,
        negativeStatements: forbidden.length,
        customerTimestampWritePossible: true,
        activationApproved: false,
        checks,
      };
    },
    async close() {
      await runtime.$disconnect();
    },
  };
}
