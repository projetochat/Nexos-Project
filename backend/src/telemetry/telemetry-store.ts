import {
  createOccurrence,
  applyCommand,
  assertInternal,
  assertTenant,
  eventKey,
  validateEvent,
  TelemetryDomainError,
  type Actor,
  type EventRule,
  type VehicleBinding,
  type TelemetryEvent,
  type Occurrence,
  type OccurrenceCommand,
} from "./telemetry-domain";

/** SQL implementation must enforce uniqueness, transactional history and optimistic version. */
export interface TelemetryTransaction {
  insertEventOnce(event: TelemetryEvent, key: string): Promise<boolean>;
  findRule(tenantId: string, integrationId: string, code: string): Promise<EventRule | null>;
  findVehicle(
    tenantId: string,
    integrationId: string,
    reference: string,
    canonical?: boolean,
  ): Promise<VehicleBinding | null>;
  saveOccurrence(record: Occurrence): Promise<void>;
  quarantine(tenantId: string, key: string, reason: string): Promise<void>;
  getOccurrence(tenantId: string, id: string): Promise<Occurrence | null>;
  membershipActive(tenantId: string, membershipId: string): Promise<boolean>;
  compareAndSave(record: Occurrence, expectedVersion: number): Promise<boolean>;
}
export interface TelemetryStore {
  transaction<T>(work: (tx: TelemetryTransaction) => Promise<T>): Promise<T>;
}
export type IngestResult = {
  status: "duplicate" | "quarantined" | "created";
  occurrenceId?: string;
  reason?: string;
};
/** Canonical events reach this boundary only after integration authentication and entitlement checks. */
export async function ingest(store: TelemetryStore, input: TelemetryEvent): Promise<IngestResult> {
  const event = validateEvent(input),
    key = eventKey(event);
  return store.transaction(async (tx) => {
    if (!(await tx.insertEventOnce(event, key))) return { status: "duplicate" };
    const rule = await tx.findRule(event.tenantId, event.integrationId, event.code);
    const vehicle = await tx.findVehicle(
      event.tenantId,
      event.integrationId,
      (event.vehicleId ?? event.vehicleExternalId)!,
      Boolean(event.vehicleId),
    );
    if (rule) assertTenant(event.tenantId, rule);
    if (vehicle) assertTenant(event.tenantId, vehicle);
    const reason = !rule
      ? "UNMAPPED_EVENT"
      : !rule.active
        ? "INACTIVE_RULE"
        : !vehicle
          ? "UNBOUND_VEHICLE"
          : null;
    if (reason) {
      await tx.quarantine(event.tenantId, key, reason);
      return { status: "quarantined", reason };
    }
    const occurrence = createOccurrence(event, rule!, vehicle!);
    await tx.saveOccurrence(occurrence);
    // No Chat call: external delivery must be persisted in an outbox and handled independently.
    return { status: "created", occurrenceId: occurrence.id };
  });
}
export async function command(
  store: TelemetryStore,
  actor: Actor,
  id: string,
  expectedVersion: number,
  input: OccurrenceCommand,
  now: string,
) {
  assertInternal(actor);
  return store.transaction(async (tx) => {
    const record = await tx.getOccurrence(actor.tenantId, id);
    if (!record) throw new TelemetryDomainError("OCCURRENCE_NOT_FOUND");
    if (!(await tx.membershipActive(actor.tenantId, actor.membershipId)))
      throw new TelemetryDomainError("MEMBERSHIP_INACTIVE");
    if (input.kind === "assign" && !(await tx.membershipActive(actor.tenantId, input.membershipId)))
      throw new TelemetryDomainError("RESPONSIBLE_INACTIVE");
    const next = applyCommand(record, actor, expectedVersion, input, now);
    if (!(await tx.compareAndSave(next, expectedVersion)))
      throw new TelemetryDomainError("OCCURRENCE_CONFLICT");
    return next;
  });
}
