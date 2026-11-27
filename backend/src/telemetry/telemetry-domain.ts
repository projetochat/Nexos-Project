import { createHash, randomUUID } from "node:crypto";

export type Provider = "getrak" | "ssx";
export type Severity = "normal" | "alert" | "urgent";
export type OccurrenceStatus = "new" | "in_treatment" | "awaiting_customer" | "completed";
export type Actor = { tenantId: string; membershipId: string; portalAccessId?: string };
export type TelemetryEvent = {
  tenantId: string;
  integrationId: string;
  provider: Provider;
  externalId: string;
  vehicleExternalId?: string;
  vehicleId?: string;
  code: string;
  occurredAt: string;
  receivedAt: string;
  latitude?: number;
  longitude?: number;
  measurements: Record<string, number | string | boolean | null>;
};
export type EventRule = {
  id: string;
  tenantId: string;
  integrationId: string;
  externalCode: string;
  name: string;
  severity: Severity;
  active: boolean;
  automaticCommunication: boolean;
  messageTemplate: string;
  responseMinutes: number | null;
};
export type VehicleBinding = {
  id: string;
  tenantId: string;
  integrationId?: string | null;
  externalId?: string | null;
  customerId: string;
};
export type TimelineEntry = {
  id: string;
  at: string;
  actorMembershipId: string | null;
  action: "received" | "assigned" | "claimed" | "status_changed" | "note" | "communication_queued";
  text: string;
  details?: {
    fromStatus?: OccurrenceStatus;
    toStatus?: OccurrenceStatus;
    previousMembershipId?: string | null;
    targetMembershipId?: string;
  };
};
export type Occurrence = {
  id: string;
  tenantId: string;
  integrationId: string;
  vehicleId: string;
  customerId: string;
  eventKey: string;
  externalEventId: string;
  eventCode: string;
  name: string;
  severity: Severity;
  status: OccurrenceStatus;
  assignedMembershipId: string | null;
  version: number;
  occurredAt: string;
  receivedAt: string;
  completedAt: string | null;
  timeline: TimelineEntry[];
};
export class TelemetryDomainError extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}
const fail = (code: string): never => {
  throw new TelemetryDomainError(code);
};
export function requiredText(value: unknown, max = 191): string {
  if (typeof value !== "string" || !value.trim() || value.length > max) return fail("INVALID_TEXT");
  return value.trim();
}
export function instant(value: unknown): string {
  if (typeof value !== "string") return fail("INVALID_INSTANT");
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.exec(
      value,
    );
  if (!match || !Number.isFinite(Date.parse(value))) return fail("INVALID_INSTANT");
  const [, year, month, day, hour, minute, second] = match;
  const calendar = new Date(`${year}-${month}-${day}T00:00:00Z`);
  if (
    calendar.toISOString().slice(0, 10) !== `${year}-${month}-${day}` ||
    Number(hour) > 23 ||
    Number(minute) > 59 ||
    Number(second) > 59
  )
    return fail("INVALID_INSTANT");
  return new Date(value).toISOString();
}
export function assertInternal(actor: Actor) {
  requiredText(actor.tenantId);
  requiredText(actor.membershipId);
  if (actor.portalAccessId) fail("INTERNAL_ACCESS_REQUIRED");
}
export function assertTenant(tenantId: string, ...records: { tenantId: string }[]) {
  if (!tenantId || records.some((record) => record.tenantId !== tenantId))
    fail("TENANT_SCOPE_MISMATCH");
}
/** Only provider identity identifies a replay. Same vehicle/code/time is not enough. */
export function eventKey(event: TelemetryEvent): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        requiredText(event.tenantId),
        requiredText(event.integrationId),
        event.provider,
        requiredText(event.externalId),
      ]),
    )
    .digest("hex");
}
export function validateEvent(event: TelemetryEvent): TelemetryEvent {
  if (!["getrak", "ssx"].includes(event.provider)) fail("UNSUPPORTED_PROVIDER");
  if (Boolean(event.vehicleId) === Boolean(event.vehicleExternalId))
    fail("VEHICLE_REFERENCE_REQUIRED");
  const normalized = {
    ...event,
    tenantId: requiredText(event.tenantId),
    integrationId: requiredText(event.integrationId),
    externalId: requiredText(event.externalId),
    ...(event.vehicleId
      ? { vehicleId: requiredText(event.vehicleId) }
      : { vehicleExternalId: requiredText(event.vehicleExternalId) }),
    code: requiredText(event.code),
    occurredAt: instant(event.occurredAt),
    receivedAt: instant(event.receivedAt),
  };
  if ((event.latitude == null) !== (event.longitude == null)) fail("INCOMPLETE_COORDINATES");
  if (event.latitude != null && (!Number.isFinite(event.latitude) || Math.abs(event.latitude) > 90))
    fail("INVALID_COORDINATES");
  if (
    event.longitude != null &&
    (!Number.isFinite(event.longitude) || Math.abs(event.longitude) > 180)
  )
    fail("INVALID_COORDINATES");
  if (
    !event.measurements ||
    typeof event.measurements !== "object" ||
    Array.isArray(event.measurements) ||
    Object.keys(event.measurements).length > 100
  )
    fail("INVALID_MEASUREMENTS");
  for (const [key, value] of Object.entries(event.measurements)) {
    requiredText(key, 80);
    if (
      value !== null &&
      typeof value !== "boolean" &&
      !(typeof value === "number" && Number.isFinite(value)) &&
      !(typeof value === "string" && value.length <= 500)
    )
      fail("INVALID_MEASUREMENTS");
  }
  return normalized;
}
export function createOccurrence(
  event: TelemetryEvent,
  rule: EventRule,
  vehicle: VehicleBinding,
): Occurrence {
  event = validateEvent(event);
  assertTenant(event.tenantId, rule, vehicle);
  if (
    event.integrationId !== rule.integrationId ||
    !(event.vehicleId
      ? event.vehicleId === vehicle.id &&
        (!vehicle.integrationId || vehicle.integrationId === event.integrationId)
      : event.integrationId === vehicle.integrationId &&
        event.vehicleExternalId === vehicle.externalId)
  )
    fail("INTEGRATION_BINDING_MISMATCH");
  if (!rule.active || rule.externalCode !== event.code) fail("RULE_NOT_APPLICABLE");
  if (!["normal", "alert", "urgent"].includes(rule.severity)) fail("INVALID_SEVERITY");
  return {
    id: randomUUID(),
    tenantId: event.tenantId,
    integrationId: event.integrationId,
    vehicleId: requiredText(vehicle.id),
    customerId: requiredText(vehicle.customerId),
    eventKey: eventKey(event),
    externalEventId: event.externalId,
    eventCode: event.code,
    name: requiredText(rule.name),
    severity: rule.severity,
    status: "new",
    assignedMembershipId: null,
    version: 1,
    occurredAt: event.occurredAt,
    receivedAt: event.receivedAt,
    completedAt: null,
    timeline: [
      {
        id: randomUUID(),
        at: event.receivedAt,
        actorMembershipId: null,
        action: "received",
        text: "Evento recebido.",
      },
    ],
  };
}
const transitions: Record<OccurrenceStatus, readonly OccurrenceStatus[]> = {
  new: ["in_treatment"],
  in_treatment: ["awaiting_customer", "completed"],
  awaiting_customer: ["in_treatment", "completed"],
  completed: [],
};
export type OccurrenceCommand =
  | { kind: "claim" }
  | { kind: "assign"; membershipId: string }
  | { kind: "note"; text: string }
  | { kind: "status"; status: OccurrenceStatus; reason?: string };
/** Repository must check version and append history atomically. No external effects here. */
export function applyCommand(
  record: Occurrence,
  actor: Actor,
  expectedVersion: number,
  command: OccurrenceCommand,
  now: string,
): Occurrence {
  assertInternal(actor);
  assertTenant(actor.tenantId, record);
  now = instant(now);
  if (record.version !== expectedVersion) fail("OCCURRENCE_CONFLICT");
  if (record.status === "completed") fail("OCCURRENCE_COMPLETED");
  const next = { ...record, timeline: [...record.timeline], version: record.version + 1 };
  let action: TimelineEntry["action"];
  let text: string;
  let details: TimelineEntry["details"];
  if (command.kind === "claim") {
    if (record.status !== "new") fail("INVALID_STATUS_TRANSITION");
    next.assignedMembershipId = actor.membershipId;
    next.status = "in_treatment";
    action = "claimed";
    text = "Tratamento assumido.";
    details = {
      fromStatus: record.status,
      toStatus: next.status,
      previousMembershipId: record.assignedMembershipId,
      targetMembershipId: actor.membershipId,
    };
  } else if (command.kind === "assign") {
    next.assignedMembershipId = requiredText(command.membershipId);
    action = "assigned";
    text = "Responsável atribuído.";
    details = {
      previousMembershipId: record.assignedMembershipId,
      targetMembershipId: next.assignedMembershipId,
    };
  } else if (command.kind === "note") {
    action = "note";
    text = requiredText(command.text, 2000);
  } else if (command.kind === "status") {
    if (!transitions[record.status].includes(command.status)) fail("INVALID_STATUS_TRANSITION");
    if (!record.assignedMembershipId) fail("RESPONSIBLE_REQUIRED");
    next.status = command.status;
    action = "status_changed";
    details = { fromStatus: record.status, toStatus: next.status };
    text = command.reason?.trim() || "Situação atualizada.";
    if (command.status === "completed") {
      text = requiredText(command.reason, 2000);
      next.completedAt = now;
    } else if (text.length > 2000) fail("INVALID_TEXT");
  } else return fail("INVALID_COMMAND");
  next.timeline.push({
    id: randomUUID(),
    at: now,
    actorMembershipId: actor.membershipId,
    action,
    text,
    ...(details ? { details } : {}),
  });
  return next;
}
export type OccurrenceFilter = {
  from?: string;
  to?: string;
  customerId?: string;
  vehicleId?: string;
  integrationId?: string;
  eventCode?: string;
  severity?: Severity;
  status?: OccurrenceStatus;
  membershipId?: string;
};
export function filterOccurrences(
  records: readonly Occurrence[],
  tenantId: string,
  filter: OccurrenceFilter,
): Occurrence[] {
  const from = filter.from ? instant(filter.from) : null;
  const to = filter.to ? instant(filter.to) : null;
  if (from && to && from >= to) fail("INVALID_PERIOD");
  return records.filter(
    (r) =>
      r.tenantId === tenantId &&
      (!from || r.occurredAt >= from) &&
      (!to || r.occurredAt < to) &&
      (!filter.customerId || r.customerId === filter.customerId) &&
      (!filter.vehicleId || r.vehicleId === filter.vehicleId) &&
      (!filter.integrationId || r.integrationId === filter.integrationId) &&
      (!filter.eventCode || r.eventCode === filter.eventCode) &&
      (!filter.severity || r.severity === filter.severity) &&
      (!filter.status || r.status === filter.status) &&
      (!filter.membershipId || r.assignedMembershipId === filter.membershipId),
  );
}
export function summarizeOccurrences(records: readonly Occurrence[]) {
  const statuses = { new: 0, in_treatment: 0, awaiting_customer: 0, completed: 0 };
  const severity = { normal: 0, alert: 0, urgent: 0 };
  for (const r of records) {
    statuses[r.status]++;
    severity[r.severity]++;
  }
  return {
    total: records.length,
    vehicles: new Set(records.map((r) => r.vehicleId)).size,
    statuses,
    severity,
  };
}
