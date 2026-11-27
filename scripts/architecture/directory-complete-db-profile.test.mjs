import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  directoryCompleteProfile,
  directoryCompleteProfileStatements,
  assertDirectoryCompleteSchema,
} from "./directory-complete-db-profile.mjs";
test("full Directory profile excludes identity credentials and DDL while declaring cross-domain residuals", () => {
  assert.equal(directoryCompleteProfile.activationApproved, false);
  const table = (n) => directoryCompleteProfile.tables.find((t) => t.model === n);
  assert.ok(!table("User").grants.SELECT.includes("passwordHash"));
  assert.ok(!table("UserInvitation").grants.SELECT.includes("tokenHash"));
  // PostgreSQL FOR SHARE requires an UPDATE privilege; only the technical timestamp is allowed.
  assert.deepEqual(table("User").grants.UPDATE, ["updatedAt"]);
  for (const protectedColumn of ["email", "passwordHash", "status", "platformRole", "avatarUrl"]) {
    assert.ok(!table("User").grants.UPDATE.includes(protectedColumn));
  }
  assert.equal(table("AuthSession").grants.INSERT, undefined);
  assert.ok(!table("AuthSession").tableGrants?.includes("DELETE"));
  assert.ok(table("Contact").tableGrants.includes("DELETE"));
  assert.ok(!table("Customer").tableGrants?.includes("DELETE"));
  assert.ok(table("Role").grants.UPDATE.includes("metadata"));
  assert.ok(table("OutboxEvent").grants.INSERT.includes("payload"));
  const sql = directoryCompleteProfileStatements({
    role: "trixus_directory_complete_proof",
    database: "test_db",
    acknowledgeDirectoryAuthority: true,
  }).join("\n");
  assert.doesNotMatch(sql, /GRANT (?:ALL|TRUNCATE) /);
  assert.match(sql, /SECURITY DEFINER/);
});
test("role, acknowledgment and schema gates remain strict", () => {
  assert.throws(() =>
    directoryCompleteProfileStatements({
      role: "trixus_directory_complete_proof",
      database: "test_db",
    }),
  );
  assert.throws(() =>
    directoryCompleteProfileStatements({
      role: "trixus_directory_catalog_proof",
      database: "test_db",
      acknowledgeDirectoryAuthority: true,
    }),
  );
  assert.throws(() =>
    directoryCompleteProfileStatements({
      role: "trixus_directory_complete_proof",
      database: "bad;db",
      acknowledgeDirectoryAuthority: true,
    }),
  );
  const schema = readFileSync("backend/prisma/schema.prisma", "utf8");
  assertDirectoryCompleteSchema(schema);
  assert.throws(() => assertDirectoryCompleteSchema(schema + "\n"));
});
