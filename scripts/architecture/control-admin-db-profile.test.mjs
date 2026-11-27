import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  controlAdminProfile,
  controlAdminProfileStatements,
  assertControlAdminSchema,
} from "./control-admin-db-profile.mjs";
import { controlProfile } from "./control-db-profile.mjs";
test("keeps original profile untouched and permits only the additional reviewed tenant fields", () => {
  const original = controlProfile.tables.find((t) => t.table === "tenants").grants.UPDATE;
  const next = controlAdminProfile.tables.find((t) => t.table === "tenants").grants.UPDATE;
  assert.ok(!original.includes("maxUsers"));
  assert.ok(next.includes("maxUsers"));
  assert.ok(next.includes("featureOverrides"));
  assert.ok(!next.includes("slug"));
  assert.equal(controlAdminProfile.activationApproved, false);
  const sql = controlAdminProfileStatements({
    role: "trixus_control_admin_runtime_test",
    database: "test_db",
    acknowledgeControlAuthority: true,
  }).join("\n");
  assert.match(sql, /GRANT UPDATE.*"featureOverrides"/);
  assert.doesNotMatch(
    sql,
    /GRANT UPDATE[^\n]*ON TABLE "public"\."(?:users|auth_sessions|contacts)"/,
  );
  const grants = sql.split("\n").filter((line) => line.startsWith("GRANT "));
  const customerUpdate = grants.find(
    (line) => line.startsWith("GRANT UPDATE") && line.includes('"public"."customers"'),
  );
  assert.equal(
    customerUpdate,
    'GRANT UPDATE ("updatedAt") ON TABLE "public"."customers" TO "trixus_control_admin_runtime_test"',
  );
  const userSelect = grants.find(
    (line) => line.startsWith("GRANT SELECT") && line.includes('"public"."users"'),
  );
  assert.ok(!userSelect.includes('"passwordHash"'));
  const invoiceUpdate = grants.find(
    (line) => line.startsWith("GRANT UPDATE") && line.includes('"public"."invoices"'),
  );
  assert.ok(invoiceUpdate.includes('"tenantId"'));
  assert.doesNotMatch(invoiceUpdate, /"subscriptionId"|"number"|"currency"|"externalReference"/);
  const counterUpdate = grants.find(
    (line) => line.startsWith("GRANT UPDATE") && line.includes('"public"."invoice_counters"'),
  );
  assert.equal(
    counterUpdate,
    'GRANT UPDATE ("lastNumber", "updatedAt") ON TABLE "public"."invoice_counters" TO "trixus_control_admin_runtime_test"',
  );
  assert.doesNotMatch(
    sql,
    /GRANT [^\n]*ON TABLE "public"\."(?:processor_ownership|release_execution_guard|_prisma_migrations)"/,
  );
  assert.throws(() =>
    controlAdminProfileStatements({
      role: "trixus_control_runtime_old",
      database: "test_db",
      acknowledgeControlAuthority: true,
    }),
  );
  assertControlAdminSchema(readFileSync("backend/prisma/schema.prisma", "utf8"));
});

test("allows provisioning the administrator presentation name without identity update authority", () => {
  const grants = controlAdminProfileStatements({
    role: "trixus_control_admin_runtime_test",
    database: "test_db",
    acknowledgeControlAuthority: true,
  });
  const insert = grants.find(
    (sql) => sql.startsWith("GRANT INSERT") && sql.includes('"public"."tenant_memberships"'),
  );
  assert.ok(insert.includes('"presentation_name"'));
  const membership = controlAdminProfile.tables.find(
    (entry) => entry.table === "tenant_memberships",
  );
  assert.equal(membership.grants.UPDATE, undefined);
  assert.equal(
    controlProfile.tables
      .find((entry) => entry.table === "tenant_memberships")
      .grants.INSERT.includes("presentation_name"),
    false,
  );
  assert.equal(
    controlAdminProfile.tables.find((entry) => entry.table === "users").grants.UPDATE,
    undefined,
  );
});

test("reads only invitation identifiers after creation", () => {
  const invitation = controlAdminProfile.tables.find((entry) => entry.table === "user_invitations");
  assert.deepEqual(invitation.grants.SELECT, ["id"]);
  assert.equal(invitation.grants.UPDATE, undefined);
});

test("Root table dictionary adds only definition metadata reads, never custom values", () => {
  const definition = controlAdminProfile.tables.find((t) => t.model === "ContactCustomField");
  assert.deepEqual(
    [...definition.grants.SELECT].sort(),
    [
      "archivedAt",
      "id",
      "tenantId",
      "table",
      "label",
      "variableKey",
      "type",
      "required",
      "mask",
      "note",
      "tab_name",
      "group_name",
      "options",
      "position",
    ].sort(),
  );
  assert.deepEqual(Object.keys(definition.grants), ["SELECT"]);
  for (const table of controlAdminProfile.tables.filter((t) =>
    ["ContactCustomFieldValue", "CustomerCustomFieldValue"].includes(t.model),
  )) {
    assert.ok(!table.grants.SELECT?.includes("value"));
  }
});
test("grants only the exact reviewed tenant-exclusive cleanup routine without global User DELETE", () => {
  const sql = controlAdminProfileStatements({
    role: "trixus_control_admin_runtime_test",
    database: "test_db",
    acknowledgeControlAuthority: true,
  }).join("\n");
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.delete_tenant_with_exclusive_logins\(text\)/,
  );
  assert.match(sql, /Tenant exclusive login cleanup is missing or changed/);
  assert.doesNotMatch(sql, /GRANT DELETE ON TABLE "public"\."users"/);
  assert.equal(
    controlAdminProfile.exclusiveLoginCleanup.signature,
    "public.delete_tenant_with_exclusive_logins(text)",
  );
});
