import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  assertServiceDataBoundary,
  assertIndependentDataClosure,
  serviceDataOwnership,
} from "./service-data-boundary.mjs";

test("every deployed service has an explicit, unchanged reviewed SQL profile", () => {
  const manifest = JSON.parse(
    readFileSync(new URL("../../backend/services.manifest.json", import.meta.url)),
  );
  assert.deepEqual(
    Object.keys(serviceDataOwnership.profiles).sort(),
    Object.keys(manifest.services).sort(),
  );
  for (const service of Object.keys(manifest.services))
    assert.equal(assertServiceDataBoundary(service).service, service);
  assert.equal(serviceDataOwnership.tables.length, 125);
  assert.equal(new Set(serviceDataOwnership.tables.map((x) => x.table)).size, 125);
  for (const table of [
    "ai_conversation_controls",
    "native_calls",
    "native_call_signals",
    "department_routing_policies",
    "department_routing_participants",
    "contact_routing_preferences",
    "membership_vacation_plans",
    "conversation_routing_states",
    "conversation_routing_history",
  ])
    assert.equal(
      serviceDataOwnership.tables.find((entry) => entry.table === table)?.logicalOwner,
      "chat",
      table,
    );
});
test("a profile cannot acquire new authority under an old review receipt", () => {
  const copy = structuredClone(serviceDataOwnership);
  copy.profiles.chat.sha256 = "0".repeat(64);
  assert.throws(() => assertServiceDataBoundary("chat", copy), /CAPABILITY_REVIEW_REQUIRED/);
  assert.throws(() => assertServiceDataBoundary("unknown"), /DATA_OWNER_PROFILE_REQUIRED/);
});
test("the existing residual flows explicitly prevent claiming independent data closure", () => {
  assert.throws(() => assertIndependentDataClosure(), /CROSS_DOMAIN_DATA_CLOSURE_INCOMPLETE/);
  assert.equal(serviceDataOwnership.logicalOwnershipOnly, true);
  assert.equal(serviceDataOwnership.sqlTenantIsolationProvided, false);
});

test("registration counters remain exclusive to their domain writers and numbers immutable", () => {
  const expected = {
    customer_registration_sequences: "directory",
    product_registration_sequences: "control",
  };
  for (const [table, owner] of Object.entries(expected)) {
    assert.equal(
      serviceDataOwnership.tables.find((entry) => entry.table === table)?.logicalOwner,
      owner,
    );
    for (const [service, receipt] of Object.entries(serviceDataOwnership.profiles)) {
      let profile = JSON.parse(
        readFileSync(new URL("../../" + receipt.file, import.meta.url), "utf8"),
      );
      for (const part of receipt.pointer.split("/").filter(Boolean)) profile = profile[part];
      const counter = profile.tables.find((entry) => entry.table === table);
      if (service !== owner) assert.equal(counter, undefined, service + " cannot access " + table);
      else {
        assert.deepEqual(counter.grants, {
          SELECT: ["scope", "currentNumber"],
          INSERT: ["scope", "currentNumber"],
          UPDATE: ["currentNumber"],
        });
        assert.equal(counter.tableGrants, undefined);
      }
      for (const entry of profile.tables.filter((entry) =>
        ["customers", "catalog_products"].includes(entry.table),
      ))
        assert.equal(entry.grants.UPDATE?.includes("registrationNumber") ?? false, false);
    }
  }
});
