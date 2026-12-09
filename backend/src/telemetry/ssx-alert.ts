import {
  TelemetryDomainError,
  requiredText,
  validateEvent,
  type TelemetryEvent,
} from "./telemetry-domain";
export type SsXAlert = {
  IdRuleViolation: number | string;
  RuleIntegrationCode: string | null;
  TrackedUnitIntegrationCode: string | null;
  IdTrackedUnitType?: number;
  InitialDate?: string;
  Date?: string;
  LatitudeStartViolation?: number | null;
  LongitudeStartViolation?: number | null;
  LatitudeViolation?: number;
  LongitudeViolation?: number;
  TelemetryList?: Array<{
    IdTelemetry: number;
    Value?: number | string | boolean | null;
    Minimum?: number | null;
    Average?: number | null;
    Maximum?: number | null;
  }>;
};
/** Names/plates are display values, never a fallback for a missing integration identity. */
export function normalizeSsxAlert(
  raw: unknown,
  scope: { tenantId: string; integrationId: string },
  receivedAt: string,
): TelemetryEvent {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new TelemetryDomainError("INVALID_PROVIDER_EVENT");
  const row = raw as SsXAlert;
  if (
    !(typeof row.IdRuleViolation === "string" && row.IdRuleViolation.trim()) &&
    !(Number.isSafeInteger(row.IdRuleViolation) && Number(row.IdRuleViolation) > 0)
  )
    throw new TelemetryDomainError("MISSING_PROVIDER_EVENT_ID");
  if (!row.RuleIntegrationCode || !row.TrackedUnitIntegrationCode)
    throw new TelemetryDomainError("PROVIDER_BINDING_REQUIRED");
  const measurements: TelemetryEvent["measurements"] = {};
  if (
    row.TelemetryList !== undefined &&
    (!Array.isArray(row.TelemetryList) || row.TelemetryList.length > 100)
  )
    throw new TelemetryDomainError("INVALID_MEASUREMENTS");
  for (const telemetry of row.TelemetryList ?? []) {
    if (
      !telemetry ||
      !Number.isSafeInteger(telemetry.IdTelemetry) ||
      telemetry.IdTelemetry < 1 ||
      Object.hasOwn(measurements, String(telemetry.IdTelemetry))
    )
      throw new TelemetryDomainError("INVALID_MEASUREMENTS");
    if (Object.hasOwn(telemetry, "Value")) {
      measurements[String(telemetry.IdTelemetry)] = telemetry.Value ?? null;
      continue;
    }
    for (const field of ["Minimum", "Average", "Maximum"] as const) {
      const value = telemetry[field];
      if (value !== undefined)
        measurements[`${telemetry.IdTelemetry}:${field.toLowerCase()}`] = value;
    }
  }
  const occurredAt = row.InitialDate ?? row.Date;
  if (row.IdTrackedUnitType !== undefined && row.IdTrackedUnitType !== 1)
    throw new TelemetryDomainError("UNSUPPORTED_TRACKED_UNIT_TYPE");
  return validateEvent({
    ...scope,
    provider: "ssx",
    externalId: String(row.IdRuleViolation),
    vehicleExternalId: requiredText(row.TrackedUnitIntegrationCode),
    code: requiredText(row.RuleIntegrationCode),
    occurredAt: occurredAt as string,
    receivedAt,
    latitude: row.LatitudeStartViolation ?? row.LatitudeViolation,
    longitude: row.LongitudeStartViolation ?? row.LongitudeViolation,
    measurements,
  });
}
