import type { DashboardComponentConfig } from "@/lib/dashboard-components";
import type { SubscriptionDashboardData } from "./dashboard-model";
import { apiRequest } from "@/lib/trixus-api";
export type CommercialKind = "products" | "plans" | "contracts" | "invoices";
export type CommercialItem = {
  id: string;
  name: string;
  kind: "USERS" | "CONNECTIONS" | "TENANT_LICENSE";
};
export type CommercialComposition = Array<{
  productId: string;
  productName: string;
  items: Array<CommercialItem & { quantity: number; unitPriceCents: number }>;
}>;
export type CommercialRecord = {
  id: string;
  code?: string;
  name?: string;
  description?: string;
  icon?: string;
  status: string;
  revision: number;
  currency: string;
  priceCents: number;
  amountCents: number;
  discountCents: number;
  totalCents: number;
  number?: string;
  version?: number;
  items?: CommercialItem[];
  composition?: CommercialComposition;
  planId?: string;
  customerId?: string;
  startsAt?: string;
  endsAt?: string | null;
  dueAt?: string;
  referenceAt?: string;
  createdAt?: string;
  updatedAt?: string;
  paidCents?: number;
  compositionSnapshot?: CommercialComposition;
  commercialSnapshot?: { customer?: { name?: string }; plan?: { name?: string } };
  history?: Array<{
    id: string;
    number: number;
    action: string;
    reason: string;
    createdAt: string;
  }>;
  versions?: Array<{ id: string; number: number; createdAt: string }>;
};
export type SubscriptionDashboardConfiguration = {
  revision: number;
  components: DashboardComponentConfig[] | null;
  canConfigure: boolean;
};
export const subscriptionsApi = {
  dashboardDetails: (filters: {
    from: string;
    to: string;
    planId?: string;
    productId?: string;
    drillGroup: string;
    drillSegment: string;
    page: number;
  }) =>
    apiRequest<{
      kind: "contracts" | "invoices";
      items: Array<{
        id: string;
        number: string;
        status: string;
        currency: string;
        amountCents: number;
        date: string;
      }>;
      total: number;
      page: number;
      pageSize: number;
    }>(
      "/subscriptions/dashboard?" +
        new URLSearchParams(
          Object.entries({ currency: "BRL", ...filters })
            .filter((entry): entry is [string, string | number] => entry[1] !== undefined)
            .map(([key, value]) => [key, String(value)]),
        ),
    ),

  dashboard: (
    month: string | undefined,
    currency: string,
    filters: { planId?: string; productId?: string; from?: string; to?: string } = {},
  ) =>
    apiRequest<SubscriptionDashboardData>(
      "/subscriptions/dashboard?" +
        new URLSearchParams(
          Object.entries({ month, currency, ...filters }).filter(
            (entry): entry is [string, string] => typeof entry[1] === "string" && !!entry[1],
          ),
        ),
    ),
  dashboardConfiguration: () =>
    apiRequest<SubscriptionDashboardConfiguration>("/subscriptions/dashboard/configuration"),
  saveDashboardConfiguration: (components: DashboardComponentConfig[], expectedRevision: number) =>
    apiRequest<SubscriptionDashboardConfiguration>("/subscriptions/dashboard/configuration", {
      method: "PUT",
      body: JSON.stringify({ components, expectedRevision }),
    }),
  list: (
    kind: CommercialKind,
    page = 1,
    filters: { q?: string; status?: string } = {},
    pageSize = 25,
  ) =>
    apiRequest<{ items: CommercialRecord[]; total: number; page: number; pageSize: number }>(
      `/subscriptions/${kind}?${new URLSearchParams({ page: String(page), pageSize: String(pageSize), ...(filters.q?.trim() ? { q: filters.q.trim() } : {}), ...(filters.status ? { status: filters.status } : {}) })}`,
    ),
  detail: (kind: CommercialKind, id: string) =>
    apiRequest<CommercialRecord>(`/subscriptions/${kind}/${encodeURIComponent(id)}`),
  save: (kind: Exclude<CommercialKind, "invoices">, id: string | null, body: unknown) =>
    apiRequest<CommercialRecord>(
      `/subscriptions/${kind}${id ? "/" + encodeURIComponent(id) : ""}`,
      { method: id ? "PUT" : "POST", body: JSON.stringify(body) },
    ),
  action: (kind: CommercialKind, id: string, action: string, body: unknown) =>
    apiRequest<CommercialRecord>(`/subscriptions/${kind}/${encodeURIComponent(id)}/${action}`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  invoice: (body: unknown) =>
    apiRequest<CommercialRecord>("/subscriptions/invoices", {
      method: "POST",
      body: JSON.stringify(body),
    }),
};
