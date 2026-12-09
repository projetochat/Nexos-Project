import { apiRequest } from "@/lib/trixus-api";
import { captureUnifiedSessionRequestGuard } from "@/lib/unified-session-runtime";
export type TelemetryStatus = "new" | "in_treatment" | "awaiting_customer" | "completed";
export type TelemetrySeverity = "normal" | "alert" | "urgent";
export type TelemetryOccurrence = {
  customerName?: string;
  plate?: string;
  vehicleName?: string;
  platformName?: string;
  operatorName?: string;
  id: string;
  name: string;
  eventCode: string;
  externalEventId: string;
  customerId: string;
  vehicleId: string;
  integrationId: string;
  severity: TelemetrySeverity;
  status: TelemetryStatus;
  assignedMembershipId: string | null;
  version: number;
  occurredAt: string;
  receivedAt: string;
  completedAt: string | null;
  timeline: Array<{
    id: string;
    at: string;
    text: string;
    action: string;
    actorMembershipId: string | null;
  }>;
};
export type TelemetryFilters = {
  drillGroup?: string;
  drillSegment?: string;
  sortBy?: string;
  sortDirection?: "asc" | "desc";
  from?: string;
  to?: string;
  search?: string;
  severity?: string;
  status?: string;
  customerId?: string;
  vehicleId?: string;
  integrationId?: string;
  eventCode?: string;
  membershipId?: string;
};
export type TelemetryList = {
  items: TelemetryOccurrence[];
  total: number;
  page: number;
  pageSize: number;
  summary: {
    total: number;
    statuses: Record<TelemetryStatus, number>;
    severity: Record<TelemetrySeverity, number>;
  };
};
async function scoped<T>(path: string, init: RequestInit = {}) {
  const current = captureUnifiedSessionRequestGuard();
  const result = await apiRequest<T>(path, init);
  current();
  return result;
}
const path = (id: string) => `/telemetry/occurrences/${encodeURIComponent(id)}`;
export const telemetryApi = {
  list: (filters: TelemetryFilters, page = 1, signal?: AbortSignal, pageSize = 25) => {
    const q = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    for (const [key, value] of Object.entries(filters)) if (value) q.set(key, value);
    return scoped<TelemetryList>(`/telemetry/occurrences?${q}`, { signal });
  },
  detail: (id: string, signal?: AbortSignal) => scoped<TelemetryOccurrence>(path(id), { signal }),
  claim: (r: TelemetryOccurrence) =>
    scoped<TelemetryOccurrence>(`${path(r.id)}/claim`, {
      method: "POST",
      body: JSON.stringify({ version: r.version }),
    }),
  assign: (r: TelemetryOccurrence, membershipId: string) =>
    scoped<TelemetryOccurrence>(`${path(r.id)}/assign`, {
      method: "POST",
      body: JSON.stringify({ version: r.version, membershipId }),
    }),
  note: (r: TelemetryOccurrence, text: string) =>
    scoped<TelemetryOccurrence>(`${path(r.id)}/notes`, {
      method: "POST",
      body: JSON.stringify({ version: r.version, text }),
    }),
  status: (r: TelemetryOccurrence, status: Exclude<TelemetryStatus, "new">, reason?: string) =>
    scoped<TelemetryOccurrence>(`${path(r.id)}/status`, {
      method: "POST",
      body: JSON.stringify({ version: r.version, status, reason }),
    }),
};
export type ResourceKind = "integrations" | "vehicles" | "rules";
export type TelemetryResource = {
  id: string;
  name: string;
  revision: number;
  tenantId: string;
  [key: string]: unknown;
};
export type TelemetryReferences = {
  customers: { id: string; name: string }[];
  operators: { id: string; name: string }[];
  integrations: TelemetryResource[];
  vehicles: TelemetryResource[];
  rules: TelemetryResource[];
  lookupLimit: number;
};
export type TelemetryDashboardData = {
  drillDownSupported?: boolean;
  total: number;
  statuses: Record<TelemetryStatus, number>;
  severity: { label: string; total: number }[];
  customers: { label: string; total: number }[];
  operators: { label: string; total: number }[];
  types: { label: string; total: number }[];
  hours: { label: string; total: number }[];
  vehicles: { label: string; total: number }[];
  inventory: { customers: number; vehicles: number };
  communicationAvailable: false;
};
const query = (value: Record<string, unknown>) =>
  new URLSearchParams(
    Object.entries(value)
      .filter(([, v]) => v !== undefined && v !== "")
      .map(([k, v]) => [k, String(v)]),
  ).toString();
export const telemetryManagementApi = {
  references: (search = "", signal?: AbortSignal) =>
    scoped<TelemetryReferences>(`/telemetry/references?${query({ search })}`, { signal }),
  resources: (
    kind: ResourceKind,
    search = "",
    page = 1,
    signal?: AbortSignal,
    pageSize = 25,
    status = "",
    filters: {
      category?: string;
      customerId?: string;
      integrationId?: string;
      severity?: string;
      sortBy?: string;
      sortDirection?: "asc" | "desc";
    } = {},
  ) =>
    scoped<{ items: TelemetryResource[]; total: number; page: number; pageSize: number }>(
      `/telemetry/resources/${kind}?${query({ search, page, pageSize, status, ...filters })}`,
      { signal },
    ),
  save: (kind: ResourceKind, id: string | null, revision: number, data: Record<string, unknown>) =>
    scoped<TelemetryResource>(
      `/telemetry/resources/${kind}${id ? "/" + encodeURIComponent(id) : ""}`,
      { method: id ? "PUT" : "POST", body: JSON.stringify({ revision, data }) },
    ),
  saveGetrakCredentials: (
    id: string,
    credentials: { centralToken: string; username: string; central: string; password: string },
  ) =>
    scoped<{ id: string; credentialConfigured: true }>(
      `/telemetry/integrations/${encodeURIComponent(id)}/credentials`,
      { method: "PUT", body: JSON.stringify(credentials) },
    ),
  removeGetrakCredentials: (id: string) =>
    scoped<{ id: string; credentialConfigured: false }>(
      `/telemetry/integrations/${encodeURIComponent(id)}/credentials`,
      { method: "DELETE" },
    ),
  testGetrakConnection: (id: string, filters: { clientId?: string; vehicleId?: string }) =>
    scoped<{ authenticated: true; subscriptionAccepted: true; protocol: "sse"; checkedAt: string }>(
      `/telemetry/integrations/${encodeURIComponent(id)}/test`,
      { method: "POST", body: JSON.stringify(filters) },
    ),
  startGetrakReceiving: (id: string) =>
    scoped<{ id: string; active: true; connectionStatus: "reconnecting" }>(
      `/telemetry/integrations/${encodeURIComponent(id)}/receiving/start`,
      { method: "POST" },
    ),
  stopGetrakReceiving: (id: string) =>
    scoped<{ id: string; active: false; connectionStatus: "stopped" }>(
      `/telemetry/integrations/${encodeURIComponent(id)}/receiving/stop`,
      { method: "POST" },
    ),
  saveSsxCredentials: (
    id: string,
    credentials: {
      username: string;
      password: string;
      hashCentral?: string;
      hashAuth: string;
      clientIntegrationCodeBus?: string;
    },
  ) =>
    scoped<{ id: string; credentialConfigured: true }>(
      `/telemetry/integrations/${encodeURIComponent(id)}/ssx-credentials`,
      { method: "PUT", body: JSON.stringify(credentials) },
    ),
  removeSsxCredentials: (id: string) =>
    scoped<{ id: string; credentialConfigured: false }>(
      `/telemetry/integrations/${encodeURIComponent(id)}/ssx-credentials`,
      { method: "DELETE" },
    ),
  testSsxConnection: (id: string) =>
    scoped<{ authenticated: true; queryAccepted: true; rowsObserved: number; checkedAt: string }>(
      `/telemetry/integrations/${encodeURIComponent(id)}/ssx-test`,
      { method: "POST" },
    ),
  startSsxReceiving: (id: string) =>
    scoped<{ id: string; active: true; connectionStatus: "reconnecting" }>(
      `/telemetry/integrations/${encodeURIComponent(id)}/ssx-receiving/start`,
      { method: "POST" },
    ),
  stopSsxReceiving: (id: string) =>
    scoped<{ id: string; active: false; connectionStatus: "stopped" }>(
      `/telemetry/integrations/${encodeURIComponent(id)}/ssx-receiving/stop`,
      { method: "POST" },
    ),
  deleteVehicle: (id: string, revision: number) =>
    scoped<{ id: string; revision: number; deleted: true }>(
      `/telemetry/resources/vehicles/${encodeURIComponent(id)}`,
      { method: "PUT", body: JSON.stringify({ revision, data: {}, action: "delete" }) },
    ),
  dashboard: (filters: TelemetryFilters = {}, signal?: AbortSignal) =>
    scoped<TelemetryDashboardData>(`/telemetry/dashboard?${query(filters)}`, { signal }),
  configuration: (signal?: AbortSignal) =>
    scoped<{
      revision: number;
      components: import("@/lib/dashboard-components").DashboardComponentConfig[] | null;
    }>("/telemetry/dashboard/configuration", { signal }),
  saveConfiguration: (
    revision: number,
    components: import("@/lib/dashboard-components").DashboardComponentConfig[] | null,
  ) =>
    scoped<{
      revision: number;
      components: import("@/lib/dashboard-components").DashboardComponentConfig[] | null;
    }>("/telemetry/dashboard/configuration", {
      method: "PUT",
      body: JSON.stringify({ revision, components }),
    }),
  record: (data: {
    integrationId: string;
    vehicleExternalId?: string;
    vehicleId?: string;
    code: string;
    occurredAt: string;
    externalId: string;
  }) =>
    scoped<{
      status: "created" | "quarantined" | "duplicate";
      occurrenceId?: string;
      reason?: string;
    }>("/telemetry/occurrences", { method: "POST", body: JSON.stringify(data) }),
};
export type TelemetryLookupRow = {
  id: string;
  name: string;
  externalId: string | null;
  externalCode: string | null;
  vehicleCount: number;
};
export function telemetryLookup(
  kind: string,
  params: { search?: string; page?: number; selected?: string; integrationId?: string },
  signal?: AbortSignal,
) {
  return scoped<{
    items: TelemetryLookupRow[];
    total: number;
    page: number;
    pageSize: number;
    selected: TelemetryLookupRow | null;
  }>(`/telemetry/lookup/${encodeURIComponent(kind)}?${query(params)}`, { signal });
}
