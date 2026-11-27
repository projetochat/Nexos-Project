import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const profile = (name) =>
  JSON.parse(readFileSync(new URL("./" + name + "-db-profile.json", import.meta.url)));
const table = (p, n) => p.tables.find((x) => x.table === n);

// The 20261113030000/040000 migrations preserve commercial IDs and explicit
// customer links in customer_commercial_profiles, then retire both legacy tables.
// Common registration is owned directly by Customer; no projection write grant remains.
function assertProtectedCommercialLink(p) {
  assert.equal(table(p, "platform_clients"), undefined);
  assert.equal(table(p, "root_customer_links"), undefined);
  const link = table(p, "customer_commercial_profiles");
  assert.deepEqual(link.grants, { SELECT: ["id", "customerTenantId", "customerId"] });
  assert.equal(link.tableGrants, undefined);
  for (const key of ["responsibleName", "responsibleEmail", "status", "tenantId"]) {
    assert.equal(link.grants.SELECT.includes(key), false);
  }
}
test("D022 Directory owns canonical Customer and only reads the protected commercial identity", () => {
  const p = profile("directory-complete");
  assertProtectedCommercialLink(p);
  const c = table(p, "customers");
  for (const key of [
    "name",
    "document",
    "city",
    "state",
    "country",
    "city_id",
    "notes",
    "updatedAt",
  ])
    assert.ok(c.grants.UPDATE.includes(key));
  assert.ok(c.grants.SELECT.includes("tenantId"));
  assert.equal(c.grants.UPDATE.includes("tenantId"), false);
  assert.equal(c.grants.UPDATE.includes("id"), false);
});
test("D022 Identity uppercase participant changes only canonical name and timestamp", () => {
  const p = profile("identity");
  assertProtectedCommercialLink(p);
  const c = table(p, "customers");
  assert.deepEqual(c.grants.UPDATE, ["name", "updatedAt"]);
  assert.equal(c.grants.INSERT, undefined);
  assert.equal(c.grants.DELETE, undefined);
  assert.equal(c.tableGrants, undefined);
  assert.ok(c.grants.SELECT.includes("tenantId"));
});
test("D022 Control reads General selection without gaining customer creation or cadastral updates", () => {
  const c = table(profile("control-admin"), "customers");
  assert.equal(c.grants.INSERT, undefined);
  assert.deepEqual(c.grants.UPDATE, ["updatedAt"]);
  for (const k of [
    "id",
    "tenantId",
    "name",
    "document",
    "city",
    "state",
    "responsibleContactName",
    "email",
  ])
    assert.ok(c.grants.SELECT.includes(k));
});
