import { describe, it, expect, vi } from "vitest";
import { validateResource, TelemetryCatalog } from "./telemetry-catalog";
import { cleanupTenantTelemetry } from "./telemetry-lifecycle.participant";
const integration = {
  name: "Getrak DEV",
  provider: "getrak",
  mode: "api",
  baseUrl: "https://api.getrak.com/",
  intervalMinutes: 60,
};
const event = {
  name: "Corte de bateria",
  integrationId: "integration-a",
  externalCode: "battery",
  severity: "urgent",
  active: true,
};
describe("Telemetry configuration boundaries", () => {
  it("saves connection metadata without inventing a tested connection or stored credential", () =>
    expect(validateResource("integrations", integration)).toMatchObject({
      connectionStatus: "not_tested",
      credentialConfigured: false,
      lastSyncAt: null,
    }));
  it.each([
    { ...integration, apiKey: "never-store" },
    {
      ...integration,
      baseUrl: ["https://", "username", ":", "password", "@example.invalid"].join(""),
    },
    { ...integration, baseUrl: "https://example.invalid/?token=value" },
    { ...integration, baseUrl: "http://127.0.0.1/" },
  ])("rejects credentials or unsafe draft metadata", (input) =>
    expect(() => validateResource("integrations", input)).toThrow(),
  );
  it("restricts Getrak to its fixed HTTPS service and supported API mode", () => {
    expect(() =>
      validateResource("integrations", { ...integration, baseUrl: "https://127.0.0.1" }),
    ).toThrow();
    expect(() => validateResource("integrations", { ...integration, mode: "webhook" })).toThrow();
  });
  it("persists explicit Getrak scope filters and timezone for the continuous receiver", () => {
    expect(
      validateResource("integrations", {
        ...integration,
        clientId: "client-17",
        vehicleId: "vehicle-42",
        timeZone: "America/Sao_Paulo",
      }),
    ).toMatchObject({
      clientId: "client-17",
      vehicleId: "vehicle-42",
      timeZone: "America/Sao_Paulo",
      active: false,
    });
  });
  it("does not turn template configuration into automatic delivery", () =>
    expect(() => validateResource("rules", { ...event, automaticCommunication: true })).toThrow(
      "indisponível",
    ));
  it("stores optional followups and escalation as explicit plans without a default SLA", () => {
    expect(validateResource("rules", event)).toMatchObject({
      responseMinutes: null,
      followups: [],
      escalation: [],
      automaticCommunication: false,
    });
    expect(
      validateResource("rules", {
        ...event,
        followups: [{ text: "Confirme a ocorrência", delayMinutes: 4 }],
        escalation: [{ afterMinutes: 8, attempts: 1, target: "supervisor" }],
      }),
    ).toMatchObject({ followups: [{ delayMinutes: 4 }], escalation: [{ afterMinutes: 8 }] });
  });
  it.each([
    { ...event, followups: [{ text: "x", delayMinutes: 0 }] },
    { ...event, escalation: [{ afterMinutes: 2, attempts: 1, target: "any_foreign_id" }] },
    { ...event, volume: 101 },
  ])("rejects invalid workflow parameters", (input) =>
    expect(() => validateResource("rules", input)).toThrow(),
  );
  it("normalizes only a valid vehicle plate and requires explicit canonical customer/origin", () => {
    expect(
      validateResource("vehicles", {
        withoutPlate: false,
        identification: "ABC-1234",
        customerId: "customer-a",
        integrationId: "integration-a",
        externalId: "external-a",
      }),
    ).toMatchObject({ identification: "ABC1234", customerId: "customer-a" });
    expect(() =>
      validateResource("vehicles", {
        withoutPlate: false,
        identification: "x",
        customerId: "customer-a",
        integrationId: "integration-a",
        externalId: "a",
      }),
    ).toThrow();
  });
  it("denies Portal direct service calls before querying a database", async () => {
    const db = { $queryRaw: vi.fn() };
    const svc = new TelemetryCatalog(db as never);
    await expect(
      svc.configuration({ tenantId: "a", membershipId: "p", roleKey: "customer_portal" } as never),
    ).rejects.toMatchObject({ status: 403 });
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });
});
describe("Explicit tenant removal compatibility", () => {
  it("does nothing before the telemetry schema exists", async () => {
    const tx = { $queryRaw: vi.fn().mockResolvedValue([{ present: 0 }]), $executeRaw: vi.fn() };
    await cleanupTenantTelemetry(tx as never, "a");
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
  it("fails closed for an incomplete schema", async () => {
    const tx = { $queryRaw: vi.fn().mockResolvedValue([{ present: 7 }]), $executeRaw: vi.fn() };
    await expect(cleanupTenantTelemetry(tx as never, "a")).rejects.toMatchObject({
      response: { code: "TELEMETRY_SCHEMA_INCOMPLETE" },
    });
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
  it("binds every purge to the requested tenant and removes children before parents", async () => {
    const tx = { $queryRaw: vi.fn().mockResolvedValue([{ present: 8 }]), $executeRaw: vi.fn() };
    await cleanupTenantTelemetry(tx as never, "a");
    expect(tx.$executeRaw).toHaveBeenCalledTimes(8);
    for (const [q] of tx.$executeRaw.mock.calls) expect(q.values).toEqual(["a"]);
    expect(tx.$executeRaw.mock.calls[0][0].sql).toContain("trixus_telemetry.history");
    expect(tx.$executeRaw.mock.calls[7][0].sql).toContain("trixus_telemetry.integrations");
  });
});

it("accepts an unplated identification and the configured categories", () => {
  const fields = {
    identification: "Lancha Azul",
    withoutPlate: true,
    category: "jetski",
    customerId: "c",
    integrationId: "i",
    externalId: "e",
  };
  expect(validateResource("vehicles", fields)).toMatchObject({
    identification: "Lancha Azul",
    withoutPlate: true,
    category: "jetski",
  });
  expect(() => validateResource("vehicles", { ...fields, withoutPlate: false })).toThrow();
  expect(() => validateResource("vehicles", { ...fields, category: "inventada" })).toThrow();
  expect(() => validateResource("vehicles", { ...fields, name: "duplicado" })).toThrow();
});

describe("integration observations removed", () => {
  it("does not generate or accept the removed notes field", () => {
    expect(validateResource("integrations", integration)).not.toHaveProperty("notes");
    expect(() => validateResource("integrations", { ...integration, notes: "old field" })).toThrow(
      "Campo de configuração não permitido.",
    );
  });
});
