import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  directoryCatalogProfile,
  directoryCatalogProfileStatements,
  assertDirectoryCatalogSchema,
} from "./directory-catalog-db-profile.mjs";
const options = {
  role: "trixus_directory_catalog_proof",
  database: "trixus_test_architecture",
  acknowledgeCatalogueAuthority: true,
};
test("catalogue profile requires explicit authority and refuses unsafe identifiers or schema drift", () => {
  assert.throws(() =>
    directoryCatalogProfileStatements({ ...options, acknowledgeCatalogueAuthority: false }),
  );
  for (const role of [
    "postgres",
    "trixus_directory_catalog_a;DROP",
    "trixus_directory_catalog_" + "x".repeat(64),
  ])
    assert.throws(() => directoryCatalogProfileStatements({ ...options, role }));
  const schema = readFileSync(
    new URL("../../backend/prisma/schema.prisma", import.meta.url),
    "utf8",
  );
  assert.doesNotThrow(() => assertDirectoryCatalogSchema(schema));
  assert.throws(() => assertDirectoryCatalogSchema(schema + "\n"));
});
test("catalogue deletion authority does not grant template, auth or contact-identity editing", () => {
  const deletes = directoryCatalogProfile.tables
    .filter((t) => t.tableGrants?.includes("DELETE"))
    .map((t) => t.table)
    .sort();
  assert.deepEqual(deletes, [
    "contact_custom_field_values",
    "contact_custom_fields",
    "customer_custom_field_values",
  ]);
  for (const table of ["campaigns", "quick_replies", "automation_rules", "schedules"])
    assert.deepEqual(
      Object.keys(directoryCatalogProfile.tables.find((t) => t.table === table).grants),
      ["SELECT"],
    );
  const contacts = directoryCatalogProfile.tables.find((t) => t.table === "contacts");
  assert.ok(!contacts.grants.UPDATE.includes("name"));
  assert.ok(!contacts.grants.SELECT.includes("phone"));
  assert.ok(
    !directoryCatalogProfile.tables
      .find((t) => t.table === "contact_custom_field_values")
      .grants.SELECT.includes("value"),
  );
  const sql = directoryCatalogProfileStatements(options).join(";\n");
  assert.doesNotMatch(
    sql,
    /^(CREATE|ALTER|DROP) ROLE|^REVOKE|TO PUBLIC|ON ALL TABLES|passwordHash/m,
  );
  assert.match(sql, /allowed_relations/);
});

test("customer value deletion preview cannot read stored values", () => {
  const value = directoryCatalogProfile.tables.find(
    (t) => t.table === "customer_custom_field_values",
  );
  assert.ok(value.tableGrants.includes("DELETE"));
  assert.ok(!value.grants.SELECT.includes("value"));
});
