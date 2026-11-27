import test from "node:test";
import assert from "node:assert/strict";
import { checkInternalCommand, checkIntegrationEnvelope } from "./stage-one-contracts.mjs";
const policy = {
  allowedCallers: ["tickets-api"],
  audience: "directory-api",
  operations: ["contact.read"],
  now: 100,
  maximumCredentialLifetime: 60,
};
const command = () => ({
  contract: "trixus.internal.design/v1",
  credential: "synthetic-only",
  tenantId: "tenant-a",
  operation: "contact.read",
  commandId: "command-1",
  idempotencyKey: "dedupe-1",
  deadline: 110,
});
const identity = () => ({
  verified: true,
  subject: "tickets-api",
  audience: "directory-api",
  operations: ["contact.read"],
  tenantId: "tenant-a",
  actorUserId: "synthetic-user",
  actorSessionId: "synthetic-session",
  issuedAt: 90,
  expiresAt: 120,
});
test("derives caller and delegated tenant from the trusted verifier result", () => {
  const result = checkInternalCommand(command(), policy, () => identity());
  assert.equal(result.tenantId, "tenant-a");
  assert.equal(result.caller, "tickets-api");
});
test("never treats a caller asserted actor or verified flag as authentication", () => {
  for (const field of ["actor", "verified", "transaction", "principal", "databaseRole"])
    assert.throws(
      () => checkInternalCommand({ ...command(), [field]: true }, policy, () => identity()),
      /CALLER_CANNOT/,
    );
  assert.throws(() => checkInternalCommand(command(), policy, () => null), /UNAUTHENTICATED/);
});
test("requires trusted verification and rejects foreign tenant, service and audience", () => {
  assert.throws(() => checkInternalCommand(command(), policy, null), /VERIFIER/);
  assert.throws(
    () => checkInternalCommand({ ...command(), tenantId: "tenant-b" }, policy, () => identity()),
    /TENANT/,
  );
  for (const change of [{ subject: "browser" }, { audience: "control-api" }])
    assert.throws(
      () => checkInternalCommand(command(), policy, () => ({ ...identity(), ...change })),
      /PROCESS_SCOPE/,
    );
});
test("rejects expired, unbounded and non-finite credential times", () => {
  for (const change of [
    { expiresAt: 100 },
    { issuedAt: 101 },
    { expiresAt: Infinity },
    { issuedAt: 1, expiresAt: 200 },
  ])
    assert.throws(
      () => checkInternalCommand(command(), policy, () => ({ ...identity(), ...change })),
      /TIME/,
    );
});
test("requires operation scope, delegated session, command identity and a bounded deadline", () => {
  assert.throws(
    () => checkInternalCommand(command(), policy, () => ({ ...identity(), operations: [] })),
    /OPERATION/,
  );
  assert.throws(
    () => checkInternalCommand(command(), policy, () => ({ ...identity(), actorSessionId: null })),
    /ACTOR/,
  );
  assert.throws(
    () => checkInternalCommand({ ...command(), idempotencyKey: "" }, policy, () => identity()),
    /IDENTITY/,
  );
  assert.throws(
    () => checkInternalCommand({ ...command(), deadline: 121 }, policy, () => identity()),
    /DEADLINE/,
  );
});
const event = () => ({
  profile: "trixus.integration.design/v1",
  version: 1,
  type: "synthetic.updated",
  tenantId: "tenant-a",
  aggregateId: "record-1",
  eventId: "event-1",
  aggregateVersion: 1,
  correlationId: "request-1",
  data: { id: "record-1" },
});
test("names event deduplication and aggregate ordering without claiming durable delivery", () => {
  assert.deepEqual(checkIntegrationEnvelope(event(), ["synthetic.updated"]), {
    deduplicationKey: JSON.stringify(["tenant-a", "synthetic.updated", "event-1"]),
    orderingKey: JSON.stringify(["tenant-a", "record-1"]),
  });
});
test("rejects incompatible events and sensitive envelope fields", () => {
  for (const change of [
    { version: 2 },
    { aggregateVersion: 0 },
    { type: "unknown" },
    { data: { refreshToken: "synthetic" } },
  ])
    assert.throws(() => checkIntegrationEnvelope({ ...event(), ...change }, ["synthetic.updated"]));
});
test("encodes tenant/aggregate tuples without cross-tenant delimiter collisions", () => {
  const first = checkIntegrationEnvelope(
    { ...event(), tenantId: "tenant:a", aggregateId: "record" },
    ["synthetic.updated"],
  );
  const second = checkIntegrationEnvelope(
    { ...event(), tenantId: "tenant", aggregateId: "a:record" },
    ["synthetic.updated"],
  );
  assert.notEqual(first.orderingKey, second.orderingKey);
  for (const patch of [{ tenantId: 1 }, { aggregateId: {} }, { correlationId: [] }, { eventId: 1 }])
    assert.throws(() => checkIntegrationEnvelope({ ...event(), ...patch }, ["synthetic.updated"]));
});
test("requires finite policy and string identifiers even in a verifier receipt", () => {
  for (const change of [{ now: NaN }, { maximumCredentialLifetime: Infinity }])
    assert.throws(() =>
      checkInternalCommand(command(), { ...policy, ...change }, () => identity()),
    );
  for (const change of [{ tenantId: {} }, { actorUserId: {} }, { actorSessionId: [] }])
    assert.throws(() =>
      checkInternalCommand(command(), policy, () => ({ ...identity(), ...change })),
    );
});
