import { describe, expect, it } from "vitest";
import { getrakQuarantineIdentity, normalizeGetrakOccurrence } from "./getrak-event";

const payload = {
  action: "occurrence:new",
  data: {
    occurrence_id: 1687213542,
    status: 3,
    opened_at: "2026-11-26 12:00:00",
    group_id: 239129,
    vehicle: { id: 901 },
    telemetry: { id: 884, name: "Ignition", client_id: 100 },
    communication: { latitude: -23.5, longitude: -46.6 },
  },
};

describe("Getrak occurrence adapter", () => {
  it("uses canonical string provider IDs and an explicitly configured timezone", () => {
    expect(
      normalizeGetrakOccurrence({
        tenantId: "tenant-a",
        integrationId: "integration-a",
        payload,
        receivedAt: "2026-11-26T15:00:02.000Z",
        timeZone: "America/Sao_Paulo",
        clientId: "100",
        vehicleId: "901",
      }),
    ).toMatchObject({
      provider: "getrak",
      externalId: "1687213542",
      vehicleExternalId: "901",
      code: "884",
      occurredAt: "2026-11-26T15:00:00.000Z",
      latitude: -23.5,
      longitude: -46.6,
      measurements: { sourceStatus: 3, sourceGroupId: 239129, sourceEventName: "Ignition" },
    });
  });
  it("does not guess a timezone and rejects invalid or DST-ambiguous local times", () => {
    expect(() =>
      normalizeGetrakOccurrence({
        tenantId: "t",
        integrationId: "i",
        payload,
        receivedAt: "2026-11-26T15:00:00.000Z",
        timeZone: "",
        clientId: "100",
        vehicleId: "901",
      }),
    ).toThrow("GETRAK_TIME_ZONE_REQUIRED");
    const ambiguous = structuredClone(payload);
    ambiguous.data.opened_at = "2026-11-01 01:30:00";
    expect(() =>
      normalizeGetrakOccurrence({
        tenantId: "t",
        integrationId: "i",
        payload: ambiguous,
        receivedAt: "2026-11-26T15:00:00.000Z",
        timeZone: "America/New_York",
        clientId: "100",
        vehicleId: "901",
      }),
    ).toThrow("GETRAK_EVENT_TIMESTAMP_AMBIGUOUS");
  });
  it("creates a deterministic quarantine identity if the provider omits occurrence_id", () => {
    const malformed = { action: "occurrence:new", data: { status: 3 } };
    expect(getrakQuarantineIdentity(malformed)).toBe(getrakQuarantineIdentity(malformed));
    expect(getrakQuarantineIdentity(malformed)).toMatch(/^invalid-[a-f0-9]{64}$/);
  });
});
