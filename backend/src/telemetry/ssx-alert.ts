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
  Date: string;
  LatitudeViolation?: number;
  LongitudeViolation?: number;
  TelemetryList?: Array<{ IdTelemetry: number; Value: number | string | boolean | null }>;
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
    measurements[String(telemetry.IdTelemetry)] = telemetry.Value;
  }
  return validateEvent({
    ...scope,
    provider: "ssx",
    externalId: String(row.IdRuleViolation),
    vehicleExternalId: requiredText(row.TrackedUnitIntegrationCode),
    code: requiredText(row.RuleIntegrationCode),
    occurredAt: row.Date,
    receivedAt,
    latitude: row.LatitudeViolation,
    longitude: row.LongitudeViolation,
    measurements,
  });
}
