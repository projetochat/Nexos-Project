import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  identityMaintenanceProfile,
  identityMaintenanceProfileStatements,
  assertIdentityMaintenanceSchema,
} from "./identity-maintenance-db-profile.mjs";
test("retention profile grants only three read columns and the explicit residual DELETE", () => {
  assert.deepEqual(
    identityMaintenanceProfile.tables.map((t) => t.table),
    ["auth_sessions"],
  );
  assert.deepEqual(identityMaintenanceProfile.tables[0].grants, {
    SELECT: ["id", "expiresAt", "revokedAt"],
  });
  assert.deepEqual(identityMaintenanceProfile.tables[0].tableGrants, ["DELETE"]);
  assert.equal(identityMaintenanceProfile.activationApproved, false);
  const sql = identityMaintenanceProfileStatements({
    role: "trixus_identity_maintenance_proof",
    database: "test_db",
    acknowledgeMaintenanceAuthority: true,
  }).join("\n");
  assert.match(sql, /GRANT DELETE ON TABLE "public"\."auth_sessions"/);
  assert.doesNotMatch(sql, /GRANT (?:INSERT|UPDATE|TRUNCATE|ALL) /);
  assert.match(sql, /SECURITY DEFINER/);
});
test("rejects missing acknowledgment, legacy identity role, identifiers and schema drift", () => {
  assert.throws(() =>
    identityMaintenanceProfileStatements({
      role: "trixus_identity_maintenance_proof",
      database: "test_db",
    }),
  );
  assert.throws(() =>
    identityMaintenanceProfileStatements({
      role: "trixus_identity_runtime_proof",
      database: "test_db",
      acknowledgeMaintenanceAuthority: true,
    }),
  );
  assert.throws(() =>
    identityMaintenanceProfileStatements({
      role: "trixus_identity_maintenance_proof",
      database: "bad;db",
      acknowledgeMaintenanceAuthority: true,
    }),
  );
  const schema = readFileSync("backend/prisma/schema.prisma", "utf8");
  assertIdentityMaintenanceSchema(schema);
  assert.throws(() => assertIdentityMaintenanceSchema(schema + "\n"));
});
