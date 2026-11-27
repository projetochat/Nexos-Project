import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  ticketsProfile,
  ticketsProfileStatements,
  assertTicketsSchema,
} from "./tickets-db-profile.mjs";
const options = {
  role: "trixus_tickets_proof",
  database: "trixus_test_architecture",
  acknowledgeTicketsAuthority: true,
};
test("Tickets SQL preparation is explicit, schema-bound, and keeps residual authority visible", () => {
  assertTicketsSchema(
    readFileSync(new URL("../../backend/prisma/schema.prisma", import.meta.url), "utf8"),
  );
  assert.throws(() => assertTicketsSchema("changed schema"));
  assert.throws(() => ticketsProfileStatements({ ...options, acknowledgeTicketsAuthority: false }));
  assert.throws(() => ticketsProfileStatements({ ...options, role: "postgres" }));
  assert.throws(() => ticketsProfileStatements({ ...options, database: 'bad"; DROP DATABASE x' }));
  const sql = ticketsProfileStatements(options).join(";\n");
  assert.match(sql, /Runtime role has ownership/);
  assert.match(sql, /PUBLIC relation privileges/);
  assert.match(sql, /SECURITY DEFINER/);
  assert.match(sql, /future table\/sequence/);
  assert.match(sql, /GRANT DELETE ON TABLE "public"\."tickets"/);
  assert.match(sql, /GRANT DELETE ON TABLE "public"\."role_permissions"/);
  assert.doesNotMatch(
    sql,
    /GRANT (?:ALL|SELECT ON|CREATE|TEMP|DELETE.*"users"|UPDATE.*"customers")/,
  );
  assert.equal(
    ticketsProfile.tables.find((entry) => entry.table === "outbox_events").tableGrants,
    undefined,
  );
  assert.equal(
    ticketsProfile.tables.some((entry) => entry.table.startsWith("commercial_")),
    false,
  );
  assert.equal(ticketsProfile.activationApproved, false);
  assert.match(
    sql,
    /GRANT SELECT \("subscriber", "state"\) ON TABLE "public"\."processor_subscriber_checkpoints"/,
  );
  const deliveries = ticketsProfile.tables.find(
    (entry) => entry.table === "processor_event_deliveries",
  );
  assert.equal(deliveries.grants.UPDATE, undefined);
  assert.equal(deliveries.tableGrants, undefined);
  assert.equal(
    ticketsProfile.tables.some((entry) =>
      ["processor_ownership", "processor_inbox_receipts", "processor_release_executions"].includes(
        entry.table,
      ),
    ),
    false,
  );
});

test("Portal CHAT allocation reads only the legacy Chat counter baseline", () => {
  const entry = ticketsProfile.tables.find(
    (table) => table.model === "ConversationProtocolCounter",
  );
  assert.deepEqual(entry.grants, { SELECT: ["tenantId", "lastNumber"] });
});
