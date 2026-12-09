import { createHash } from "node:crypto";
import { instant, type TelemetryEvent } from "./telemetry-domain";

export type GetrakOccurrenceEnvelope = {
  tenantId: string;
  integrationId: string;
  payload: unknown;
  receivedAt: string;
  timeZone: string;
  clientId?: string;
  vehicleId?: string;
};

export function normalizeGetrakOccurrence(input: GetrakOccurrenceEnvelope): TelemetryEvent {
  const envelope = object(input.payload);
  if (envelope.action !== "occurrence:new") throw new Error("GETRAK_ACTION_UNSUPPORTED");
  const data = object(envelope.data);
  const vehicle = object(data.vehicle);
  const telemetry = object(data.telemetry);
  const occurrenceId = scalar(data.occurrence_id);
  const vehicleId = scalar(vehicle.id);
  const clientId = scalar(telemetry.client_id);
  const code = scalar(telemetry.id);
  if (!occurrenceId || !vehicleId || !clientId || !code)
    throw new Error("GETRAK_EVENT_IDENTITY_MISSING");
  if (
    (input.vehicleId && vehicleId !== input.vehicleId) ||
    (input.clientId && clientId !== input.clientId)
  )
    throw new Error("GETRAK_SCOPE_MISMATCH");
  const openedAt = scalar(data.opened_at);
  if (!openedAt) throw new Error("GETRAK_EVENT_TIMESTAMP_MISSING");
  const occurredAt = /(?:Z|[+-]\d{2}:\d{2})$/i.test(openedAt)
    ? instant(openedAt)
    : localTimeToIso(openedAt, input.timeZone);
  const communication = object(data.communication);
  const latitude = numeric(communication.latitude);
  const longitude = numeric(communication.longitude);
  const measurements: Record<string, number | string | boolean | null> = {
    source: "getrak.realtime.occurrence:new",
    sourceClientId: clientId,
    ...(data.status === undefined ? {} : { sourceStatus: primitive(data.status) }),
    ...(data.group_id === undefined ? {} : { sourceGroupId: primitive(data.group_id) }),
    ...(telemetry.name === undefined ? {} : { sourceEventName: primitive(telemetry.name) }),
  };
  return {
    tenantId: input.tenantId,
    integrationId: input.integrationId,
    provider: "getrak",
    externalId: occurrenceId,
    vehicleExternalId: vehicleId,
    code,
    occurredAt,
    receivedAt: input.receivedAt,
    ...(latitude === undefined && longitude === undefined ? {} : { latitude, longitude }),
    measurements,
  };
}

export function getrakQuarantineIdentity(payload: unknown) {
  const envelope = isObject(payload) ? payload : {};
  const data = isObject(envelope.data) ? envelope.data : {};
  const occurrenceId = scalar(data.occurrence_id);
  const digest = createHash("sha256")
    .update(JSON.stringify(payload).slice(0, 256_000))
    .digest("hex");
  return occurrenceId ? `rejected-${occurrenceId}-${digest}` : `invalid-${digest}`;
}

function localTimeToIso(value: string, timeZone: string) {
  if (!timeZone || timeZone.length > 80) throw new Error("GETRAK_TIME_ZONE_REQUIRED");
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(0);
  } catch {
    throw new Error("GETRAK_TIME_ZONE_INVALID");
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/.exec(value);
  if (!match) throw new Error("GETRAK_EVENT_TIMESTAMP_INVALID");
  const [, y, mo, d, h, mi, s, fraction = "0"] = match;
  const wanted = [Number(y), Number(mo), Number(d), Number(h), Number(mi), Number(s)];
  const wall = Date.UTC(wanted[0], wanted[1] - 1, wanted[2], wanted[3], wanted[4], wanted[5]);
  const wallDate = new Date(wall);
  if (
    wallDate.getUTCFullYear() !== wanted[0] ||
    wallDate.getUTCMonth() + 1 !== wanted[1] ||
    wallDate.getUTCDate() !== wanted[2] ||
    wanted[3] > 23 ||
    wanted[4] > 59 ||
    wanted[5] > 59
  )
    throw new Error("GETRAK_EVENT_TIMESTAMP_INVALID");
  const fmt = new Intl.DateTimeFormat("en-US-u-ca-gregory-nu-latn", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const partsAt = (ms: number) => {
    const parts = Object.fromEntries(
      fmt
        .formatToParts(new Date(ms))
        .filter((p) => p.type !== "literal")
        .map((p) => [p.type, Number(p.value)]),
    );
    return [parts.year, parts.month, parts.day, parts.hour, parts.minute, parts.second] as number[];
  };
  const shown = partsAt(wall);
  const shownUtc = Date.UTC(shown[0], shown[1] - 1, shown[2], shown[3], shown[4], shown[5]);
  const candidate = wall - (shownUtc - wall);
  const resolved = partsAt(candidate);
  if (resolved.some((part, index) => part !== wanted[index]))
    throw new Error("GETRAK_EVENT_TIMESTAMP_AMBIGUOUS");
  const alternate = partsAt(candidate + 60 * 60 * 1000);
  if (alternate.every((part, index) => part === wanted[index]))
    throw new Error("GETRAK_EVENT_TIMESTAMP_AMBIGUOUS");
  return new Date(candidate + Number(`0.${fraction}`) * 1000).toISOString();
}

function object(value: unknown): Record<string, unknown> {
  if (!isObject(value)) throw new Error("GETRAK_EVENT_INVALID");
  return value;
}
function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function scalar(value: unknown) {
  return typeof value === "string" || (typeof value === "number" && Number.isFinite(value))
    ? String(value).trim().slice(0, 191)
    : "";
}
function numeric(value: unknown) {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : typeof value === "string" && value.trim() && Number.isFinite(Number(value))
      ? Number(value)
      : undefined;
}
function primitive(value: unknown): number | string | boolean | null {
  if (
    value === null ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  )
    return value as number | boolean | null;
  return typeof value === "string" ? value.slice(0, 500) : String(value).slice(0, 500);
}
