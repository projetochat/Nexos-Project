import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { assertControlSchema, controlProfileStatements } from "./control-db-profile.mjs";

test("rejects injection, ambiguous roles and invalid identifiers before preparing SQL", () => {
  for (const role of [
    "postgres",
    "public",
    'trixus_control_runtime_x"; DROP ROLE postgres;',
    "trixus_control_runtime_" + "x".repeat(64),
  ])
    assert.throws(() =>
      controlProfileStatements({
        role,
        database: "test_db",
        acknowledgeControlAuthority: true,
      }),
    );
  assert.throws(() =>
    controlProfileStatements({
      role: "trixus_control_runtime_test",
      database: "test_db; drop database x",
      acknowledgeControlAuthority: true,
    }),
  );
  assert.throws(() =>
    controlProfileStatements({
      role: "trixus_control_runtime_test",
      database: "test_db",
      acknowledgeControlAuthority: true,
      schema: 'public";',
    }),
  );
});

test("requires a reviewed Prisma schema snapshot", () => {
  const schema = readFileSync(
    new URL("../../backend/prisma/schema.prisma", import.meta.url),
    "utf8",
  );
  assert.doesNotThrow(() => assertControlSchema(schema));
  assert.throws(() => assertControlSchema(schema + "\n// schema changed"), /schema review/);
});

test("preparation never provisions roles, changes PUBLIC or grants password read", () => {
  const sql = controlProfileStatements({
    role: "trixus_control_runtime_test",
    database: "test_db",
    acknowledgeControlAuthority: true,
  }).join(";\n");
  assert.doesNotMatch(sql, /^(CREATE|ALTER|DROP) ROLE|^REVOKE|TO PUBLIC|ON ALL TABLES/m);

  assert.match(sql, /GRANT DELETE ON TABLE "public"\."role_permissions"/);
  const deletes = sql.split("\n").filter((line) => line.startsWith("GRANT DELETE"));
  assert.equal(deletes.length, 1);
  assert.match(sql, /allowed_relations jsonb/);
  assert.doesNotMatch(sql, /GRANT SELECT[^\n]*passwordHash/);
  assert.doesNotMatch(sql, /GRANT UPDATE[^\n]*ON TABLE "public"\."users"/);
  assert.doesNotMatch(sql, /GRANT INSERT[^\n]*platformRole/);
});

test("requires explicit acknowledgement of bootstrap and residual table authority", () => {
  assert.throws(
    () =>
      controlProfileStatements({
        role: "trixus_control_runtime_test",
        database: "test_db",
      }),
    /acknowledgement/,
  );
});

test("Control writes stay within technical lifecycle/bootstrap, never other module or credential writes", () => {
  const sql = controlProfileStatements({
    role: "trixus_control_runtime_test",
    database: "test_db",
    acknowledgeControlAuthority: true,
  }).join(";\n");
  assert.match(
    sql,
    /GRANT UPDATE \("status", "authRevokedAt", "suspensionReason", "suspendedAt", "terminatedAt", "updatedAt"\) ON TABLE "public"\."tenants"/,
  );
  assert.doesNotMatch(
    sql,
    /GRANT (INSERT|UPDATE)[^\n]*ON TABLE "public"\."(?:auth_sessions|impersonation_sessions|customers|contacts|tenant_subscriptions|plans|product_membership_access|product_connection_access|messaging_connections|catalog_products)"/,
  );
  assert.doesNotMatch(sql, /ON TABLE "public"\."commercial_/);
  assert.doesNotMatch(sql, /GRANT SELECT[^\n]*(passwordHash|handoffCodeHash|handoffChallenge)/);
});
