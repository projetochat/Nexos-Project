import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import {
  assertSubscriptionsSchema,
  subscriptionsProfileStatements,
} from "./subscriptions-db-profile.mjs";

test("rejects injection, ambiguous roles and invalid identifiers before preparing SQL", () => {
  for (const role of [
    "postgres",
    "public",
    'trixus_subscriptions_x"; DROP ROLE postgres;',
    "trixus_subscriptions_" + "x".repeat(64),
  ])
    assert.throws(() =>
      subscriptionsProfileStatements({
        role,
        database: "test_db",
        acceptCustomerTimestampWrite: true,
      }),
    );
  assert.throws(() =>
    subscriptionsProfileStatements({
      role: "trixus_subscriptions_test",
      database: "test_db; drop database x",
      acceptCustomerTimestampWrite: true,
    }),
  );
  assert.throws(() =>
    subscriptionsProfileStatements({
      role: "trixus_subscriptions_test",
      database: "test_db",
      acceptCustomerTimestampWrite: true,
      schema: 'public";',
    }),
  );
});

test("requires a reviewed Prisma schema snapshot", () => {
  const schema = readFileSync(
    new URL("../../backend/prisma/schema.prisma", import.meta.url),
    "utf8",
  );
  assert.doesNotThrow(() => assertSubscriptionsSchema(schema));
  assert.throws(() => assertSubscriptionsSchema(schema + "\n// schema changed"), /schema review/);
});

test("preparation never provisions roles, changes PUBLIC or grants password read", () => {
  const sql = subscriptionsProfileStatements({
    role: "trixus_subscriptions_test",
    database: "test_db",
    acceptCustomerTimestampWrite: true,
  }).join(";\n");
  assert.doesNotMatch(sql, /^(CREATE|ALTER|DROP) ROLE|^REVOKE|TO PUBLIC|ON ALL TABLES/m);
  assert.doesNotMatch(sql, /passwordHash/);
  assert.match(sql, /GRANT UPDATE \("updatedAt"\) ON TABLE "public"\."customers"/);
  assert.doesNotMatch(
    sql,
    /GRANT (?:INSERT|UPDATE).*ON TABLE "public"\."(?:users|tenants|platform_settings|tenant_subscriptions|contacts|auth_sessions)"/,
  );
  assert.doesNotMatch(
    sql,
    /GRANT (?:UPDATE|DELETE).*ON TABLE "public"\."commercial_(?:plan_versions|contract_history|invoice_history|audit_logs|operations)"/,
  );
});

test("refuses preparation without explicit acknowledgement of residual customer timestamp write", () => {
  assert.throws(
    () =>
      subscriptionsProfileStatements({ role: "trixus_subscriptions_test", database: "test_db" }),
    /acknowledgement/,
  );
});
