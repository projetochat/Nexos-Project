import { describe, it, expect } from "vitest";
import {
  createOccurrence,
  applyCommand,
  eventKey,
  validateEvent,
  filterOccurrences,
  summarizeOccurrences,
  type EventRule,
  type TelemetryEvent,
  type VehicleBinding,
} from "./telemetry-domain";
import { normalizeSsxAlert } from "./ssx-alert";
const now = "2026-11-11T12:00:00Z";
const event: TelemetryEvent = {
  tenantId: "tenant-a",
  integrationId: "ssx-a",
  provider: "ssx",
  externalId: "123",
  vehicleExternalId: "v1",
  code: "battery",
  occurredAt: now,
  receivedAt: now,
  measurements: {},
};
const rule: EventRule = {
  id: "r1",
  tenantId: event.tenantId,
  integrationId: event.integrationId,
  externalCode: event.code,
  name: "Alimentação desconectada",
  severity: "urgent",
  active: true,
  automaticCommunication: false,
  messageTemplate: "",
  responseMinutes: null,
};
const vehicle: VehicleBinding = {
  id: "v1",
  tenantId: event.tenantId,
  integrationId: event.integrationId,
  externalId: "v1",
  customerId: "customer-a",
};
const actor = { tenantId: "tenant-a", membershipId: "operator-a" };
const create = () => createOccurrence(event, rule, vehicle);
describe("telemetry occurrence boundary", () => {
  it("preserves separate occurrence and receipt times", () => {
    const record = createOccurrence(
      { ...event, occurredAt: "2026-11-10T08:00:00-03:00" },
      rule,
      vehicle,
    );
    expect(record.occurredAt).toBe("2026-11-10T11:00:00.000Z");
    expect(record.receivedAt).toBe("2026-11-11T12:00:00.000Z");
  });
  it("keys provider identities, never merges events by vehicle/time", () => {
    expect(eventKey(event)).not.toBe(eventKey({ ...event, externalId: "124" }));
    expect(eventKey(event)).not.toBe(eventKey({ ...event, tenantId: "tenant-b" }));
    expect(eventKey(event)).not.toBe(eventKey({ ...event, integrationId: "ssx-b" }));
    expect(eventKey(event)).toBe(eventKey({ ...event, receivedAt: "2026-11-12T00:00:00Z" }));
  });
  it.each(["rule", "vehicle"])("rejects a foreign tenant %s", (kind) => {
    expect(() =>
      createOccurrence(
        event,
        kind === "rule" ? { ...rule, tenantId: "b" } : rule,
        kind === "vehicle" ? { ...vehicle, tenantId: "b" } : vehicle,
      ),
    ).toThrow("TENANT_SCOPE_MISMATCH");
  });
  it("rejects another integration's vehicle", () =>
    expect(() => createOccurrence(event, rule, { ...vehicle, integrationId: "b" })).toThrow(
      "INTEGRATION_BINDING_MISMATCH",
    ));
  it("does not infer applicability from event names", () =>
    expect(() => createOccurrence(event, { ...rule, externalCode: "other" }, vehicle)).toThrow(
      "RULE_NOT_APPLICABLE",
    ));
  it("requires a responsible operator before treatment", () =>
    expect(() =>
      applyCommand(create(), actor, 1, { kind: "status", status: "in_treatment" }, now),
    ).toThrow("RESPONSIBLE_REQUIRED"));
  it("records assignment, treatment, waiting, return and reasoned completion", () => {
    let r = applyCommand(create(), actor, 1, { kind: "assign", membershipId: "operator-a" }, now);
    r = applyCommand(r, actor, 2, { kind: "status", status: "in_treatment" }, now);
    r = applyCommand(r, actor, 3, { kind: "status", status: "awaiting_customer" }, now);
    r = applyCommand(r, actor, 4, { kind: "status", status: "in_treatment" }, now);
    expect(() => applyCommand(r, actor, 5, { kind: "status", status: "completed" }, now)).toThrow(
      "INVALID_TEXT",
    );
    r = applyCommand(
      r,
      actor,
      5,
      { kind: "status", status: "completed", reason: "Cliente confirmou a verificação." },
      now,
    );
    expect(r.timeline).toHaveLength(6);
    expect(r.completedAt).not.toBeNull();
    expect(() => applyCommand(r, actor, 6, { kind: "note", text: "x" }, now)).toThrow(
      "OCCURRENCE_COMPLETED",
    );
  });
  it("does not mutate prior snapshots", () => {
    const r = create();
    const next = applyCommand(r, actor, 1, { kind: "note", text: "Verificando." }, now);
    expect(r.timeline).toHaveLength(1);
    expect(next.timeline).toHaveLength(2);
  });
  it("rejects stale edits", () =>
    expect(() => applyCommand(create(), actor, 2, { kind: "note", text: "x" }, now)).toThrow(
      "OCCURRENCE_CONFLICT",
    ));
  it("rejects portal operators", () =>
    expect(() =>
      applyCommand(
        create(),
        { ...actor, portalAccessId: "portal" },
        1,
        { kind: "note", text: "x" },
        now,
      ),
    ).toThrow("INTERNAL_ACCESS_REQUIRED"));
  it("rejects cross-tenant edits", () =>
    expect(() =>
      applyCommand(create(), { ...actor, tenantId: "b" }, 1, { kind: "note", text: "x" }, now),
    ).toThrow("TENANT_SCOPE_MISMATCH"));
  it.each([{ latitude: 91, longitude: 0 }, { latitude: 0 }, { latitude: 0, longitude: NaN }])(
    "rejects invalid coordinates %j",
    (patch) => expect(() => validateEvent({ ...event, ...patch })).toThrow(),
  );
  it("requires timezone and bounded primitive measurements", () => {
    expect(() => validateEvent({ ...event, occurredAt: "2026-11-11T12:00:00" })).toThrow(
      "INVALID_INSTANT",
    );
    expect(() => validateEvent({ ...event, measurements: { voltage: Infinity } })).toThrow(
      "INVALID_MEASUREMENTS",
    );
  });
  it("uses one filtered cohort for dashboard and list with exclusive end", () => {
    const r = create();
    const records = [
      r,
      { ...r, id: "b", tenantId: "b" },
      { ...r, id: "c", severity: "normal" as const },
    ];
    const selected = filterOccurrences(records, "tenant-a", {
      severity: "urgent",
      from: "2026-11-11T00:00:00Z",
      to: "2026-11-12T00:00:00Z",
    });
    expect(summarizeOccurrences(selected)).toEqual({
      total: 1,
      vehicles: 1,
      statuses: { new: 1, in_treatment: 0, awaiting_customer: 0, completed: 0 },
      severity: { normal: 0, alert: 0, urgent: 1 },
    });
    expect(filterOccurrences([r], "tenant-a", { to: now })).toHaveLength(0);
  });
});
describe("SSX alerts", () => {
  const raw = {
    IdRuleViolation: 123,
    RuleIntegrationCode: "battery",
    TrackedUnitIntegrationCode: "v1",
    Date: now,
    TelemetryList: [{ IdTelemetry: 7, Value: 12.5 }],
  };
  it("normalizes stable IDs and telemetry without retaining client personal data", () => {
    const e = normalizeSsxAlert(
      { ...raw, Driver: "private", LicensePlate: "display" },
      { tenantId: "tenant-a", integrationId: "ssx-a" },
      now,
    );
    expect(e.measurements).toEqual({ "7": 12.5 });
    expect(e).not.toHaveProperty("Driver");
    expect(e.externalId).toBe("123");
  });
  it.each(["RuleIntegrationCode", "TrackedUnitIntegrationCode"])(
    "rejects missing binding %s instead of guessing by name",
    (key) =>
      expect(() =>
        normalizeSsxAlert(
          { ...raw, [key]: null },
          { tenantId: "tenant-a", integrationId: "ssx-a" },
          now,
        ),
      ).toThrow("PROVIDER_BINDING_REQUIRED"),
  );
  it("rejects unsafe numeric identifiers", () =>
    expect(() =>
      normalizeSsxAlert(
        { ...raw, IdRuleViolation: Number.MAX_SAFE_INTEGER + 1 },
        { tenantId: "tenant-a", integrationId: "ssx-a" },
        now,
      ),
    ).toThrow("MISSING_PROVIDER_EVENT_ID"));
  it("rejects duplicate telemetry identifiers", () =>
    expect(() =>
      normalizeSsxAlert(
        {
          ...raw,
          TelemetryList: [
            { IdTelemetry: 7, Value: 1 },
            { IdTelemetry: 7, Value: 2 },
          ],
        },
        { tenantId: "tenant-a", integrationId: "ssx-a" },
        now,
      ),
    ).toThrow("INVALID_MEASUREMENTS"));
});

it("allows a manual canonical reference to an unbound vehicle while retaining external binding checks", () => {
  const unbound = { ...vehicle, id: "manual-v", integrationId: null, externalId: null };
  expect(
    createOccurrence(
      { ...event, vehicleExternalId: undefined, vehicleId: "manual-v" },
      rule,
      unbound,
    ).vehicleId,
  ).toBe("manual-v");
  expect(() => createOccurrence(event, rule, unbound)).toThrow("INTEGRATION_BINDING_MISMATCH");
});
