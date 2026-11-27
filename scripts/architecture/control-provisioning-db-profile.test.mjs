import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import {
  assertControlProvisioningSchema,
  controlProvisioningProfileStatements,
} from "./control-provisioning-db-profile.mjs";

test("rejects injection, ambiguous roles and invalid identifiers before preparing SQL", () => {
  for (const role of [
    "postgres",
    "public",
    'trixus_control_provisioning_x"; DROP ROLE postgres;',
    "trixus_control_provisioning_" + "x".repeat(64),
  ])
    assert.throws(() =>
      controlProvisioningProfileStatements({
        role,
        database: "test_db",
        acknowledgeProvisioningAuthority: true,
      }),
    );
  assert.throws(() =>
    controlProvisioningProfileStatements({
      role: "trixus_control_provisioning_test",
      database: "test_db; drop database x",
      acknowledgeProvisioningAuthority: true,
    }),
  );
  assert.throws(() =>
    controlProvisioningProfileStatements({
      role: "trixus_control_provisioning_test",
      database: "test_db",
      acknowledgeProvisioningAuthority: true,
      schema: 'public";',
    }),
  );
});

test("requires a reviewed Prisma schema snapshot", () => {
  const schema = readFileSync(
    new URL("../../backend/prisma/schema.prisma", import.meta.url),
    "utf8",
  );
  assert.doesNotThrow(() => assertControlProvisioningSchema(schema));
  assert.throws(
    () => assertControlProvisioningSchema(schema + "\n// schema changed"),
    /schema review/,
  );
});

test("preparation never provisions roles, changes PUBLIC or grants password read", () => {
  const sql = controlProvisioningProfileStatements({
    role: "trixus_control_provisioning_test",
    database: "test_db",
    acknowledgeProvisioningAuthority: true,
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
      controlProvisioningProfileStatements({
        role: "trixus_control_provisioning_test",
        database: "test_db",
      }),
    /acknowledgement/,
  );
});
