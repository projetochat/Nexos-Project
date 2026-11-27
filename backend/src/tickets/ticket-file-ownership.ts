import { randomUUID } from "node:crypto";
/** Storage keys are immutable server-generated references, never browser paths. */
export function isTicketObjectKey(key: unknown, tenantId: string, ticketId: string): key is string {
  return (
    typeof key === "string" &&
    key.startsWith(`tenants/${tenantId}/tickets/${ticketId}/`) &&
    !key.includes("\\") &&
    !key.includes("\0") &&
    key.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..")
  );
}
export function ticketCleanupPayload(ticketId: string, objectKeys: string[]) {
  return { ticketId, objectKeys, watch: true, cleanupGeneration: randomUUID() };
}
