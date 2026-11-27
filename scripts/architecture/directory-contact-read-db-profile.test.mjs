import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  directoryContactReadProfile,
  directoryContactReadProfileStatements,
  assertDirectoryContactReadSchema,
} from "./directory-contact-read-db-profile.mjs";

const options = {
  role: "trixus_directory_read_proof",
  database: "trixus_test_architecture",
  acknowledgeContactPersonalData: true,
};
test("read-only contact profile requires explicit personal-data acknowledgement and reviewed schema", () => {
  assert.throws(() =>
    directoryContactReadProfileStatements({ ...options, acknowledgeContactPersonalData: false }),
  );
  for (const role of [
    "postgres",
    "trixus_directory_catalog_proof",
    "trixus_directory_read_x;DROP",
    "trixus_directory_read_" + "x".repeat(64),
  ]) {
    assert.throws(() => directoryContactReadProfileStatements({ ...options, role }));
  }
  const schema = readFileSync(
    new URL("../../backend/prisma/schema.prisma", import.meta.url),
    "utf8",
  );
  assert.doesNotThrow(() => assertDirectoryContactReadSchema(schema));
  assert.throws(() => assertDirectoryContactReadSchema(schema + "\n"));
});
test("contact detail authority is explicit and never grants data writes or unrelated message/template reads", () => {
  assert.equal(directoryContactReadProfile.tables.length, 24);
  assert.deepEqual(
    directoryContactReadProfile.tables.find((t) => t.table === "tenant_onboarding_states").grants,
    { SELECT: ["tenantId", "status"] },
  );
  for (const entry of directoryContactReadProfile.tables) {
    assert.deepEqual(Object.keys(entry.grants), ["SELECT"]);
    assert.equal(entry.tableGrants, undefined);
  }
  const contact = directoryContactReadProfile.tables.find((t) => t.table === "contacts");
  assert.ok(contact.grants.SELECT.includes("phone"));
  assert.ok(
    directoryContactReadProfile.tables
      .find((t) => t.table === "contact_custom_field_values")
      .grants.SELECT.includes("value"),
  );
  assert.ok(
    !directoryContactReadProfile.tables
      .find((t) => t.table === "users")
      .grants.SELECT.includes("email"),
  );
  for (const name of [
    "messages",
    "campaigns",
    "quick_replies",
    "automation_rules",
    "schedules",
    "commercial_contracts",
  ]) {
    assert.equal(
      directoryContactReadProfile.tables.find((t) => t.table === name),
      undefined,
    );
  }
  const sql = directoryContactReadProfileStatements(options).join(";\n");
  assert.doesNotMatch(
    sql,
    /^GRANT (?:INSERT|UPDATE|DELETE|TRUNCATE|ALL)|^(?:CREATE|ALTER|DROP) ROLE|^REVOKE|TO PUBLIC|ON ALL TABLES|passwordHash/m,
  );
  assert.match(sql, /ownership, membership or administrative capabilities/);
  assert.match(sql, /unexpected column privileges/);
});
