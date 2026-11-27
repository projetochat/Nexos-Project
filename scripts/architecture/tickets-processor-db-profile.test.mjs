import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  ticketsProcessorProfile,
  assertTicketsProcessorSchema,
  ticketsProcessorProfileStatements,
} from "./tickets-processor-db-profile.mjs";
const options = {
  role: "trixus_tickets_processor_proof",
  database: "trixus_test_architecture",
  acknowledgeTicketsProcessorAuthority: true,
};
test("Ticket processor profile refuses unreviewed schema, role injection and implicit cross-domain authority", () => {
  assertTicketsProcessorSchema(
    readFileSync(new URL("../../backend/prisma/schema.prisma", import.meta.url), "utf8"),
  );
  assert.throws(() => assertTicketsProcessorSchema("changed"));
  assert.throws(() =>
    ticketsProcessorProfileStatements({ ...options, acknowledgeTicketsProcessorAuthority: false }),
  );
  assert.throws(() => ticketsProcessorProfileStatements({ ...options, role: "postgres" }));
  assert.throws(() =>
    ticketsProcessorProfileStatements({ ...options, database: 'bad"; DROP DATABASE x' }),
  );
  const sql = ticketsProcessorProfileStatements(options).join(";\n");
  assert.match(sql, /Runtime role has ownership/);
  assert.match(sql, /PUBLIC relation privileges/);
  assert.match(sql, /SECURITY DEFINER/);
  assert.match(sql, /future table\/sequence/);
  assert.doesNotMatch(sql, /GRANT (?:ALL|CREATE|TEMP|DELETE)|ON TABLE "public"\."users"/);
  assert.equal(
    ticketsProcessorProfile.tables.find((entry) => entry.table === "tickets").grants.UPDATE,
    undefined,
  );
  assert.deepEqual(
    ticketsProcessorProfile.tables.find((entry) => entry.table === "ticket_history").grants.SELECT,
    ["id"],
  );
  assert.deepEqual(
    Object.keys(
      ticketsProcessorProfile.tables.find((entry) => entry.table === "outbox_events").grants,
    ).sort(),
    ["INSERT", "SELECT", "UPDATE"],
  );
  assert.equal(ticketsProcessorProfile.activationApproved, false);
});
