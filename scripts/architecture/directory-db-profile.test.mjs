import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { assertDirectorySchema, directoryProfileStatements } from "./directory-db-profile.mjs";

test("rejects injection, ambiguous roles and invalid identifiers before preparing SQL", () => {
  for (const role of [
    "postgres",
    "public",
    'trixus_directory_x"; DROP ROLE postgres;',
    "trixus_directory_" + "x".repeat(64),
  ])
    assert.throws(() => directoryProfileStatements({ role, database: "test_db" }));
  assert.throws(() =>
    directoryProfileStatements({
      role: "trixus_directory_test",
      database: "test_db; drop database x",
    }),
  );
  assert.throws(() =>
    directoryProfileStatements({
      role: "trixus_directory_test",
      database: "test_db",
      schema: 'public";',
    }),
  );
});

test("requires a reviewed Prisma schema snapshot", () => {
  const schema = readFileSync(
    new URL("../../backend/prisma/schema.prisma", import.meta.url),
    "utf8",
  );
  assert.doesNotThrow(() => assertDirectorySchema(schema));
  assert.throws(() => assertDirectorySchema(schema + "\n// schema changed"), /schema review/);
});

test("preparation never provisions roles, changes PUBLIC or grants password read", () => {
  const sql = directoryProfileStatements({
    role: "trixus_directory_test",
    database: "test_db",
  }).join(";\n");
  assert.doesNotMatch(sql, /^(CREATE|ALTER|DROP) ROLE|^REVOKE|TO PUBLIC|ON ALL TABLES/m);
  assert.doesNotMatch(sql, /passwordHash/);
  assert.match(
    sql,
    /GRANT UPDATE \("customerId", "customerDepartmentId", "updatedAt"\) ON TABLE "public"\."contacts"/,
  );
});
