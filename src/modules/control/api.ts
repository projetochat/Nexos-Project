import { apiRequest } from "@/lib/trixus-api";
export const CONTROL_FEATURES = [
  "chat",
  "campaigns",
  "tickets",
  "subscriptions",
  "multipleConnections",
  "storage",
  "realtime",
  "contacts",
  "groups",
  "conversationHistory",
  "quickMessages",
  "appointments",
] as const;
export const CONTROL_LIMITS = [
  "maxUsers",
  "maxDepartments",
  "maxConnections",
  "maxCampaigns",
  "maxContacts",
  "maxCampaignRecipients",
  "maxStorageBytes",
] as const;
export type ControlPolicy = {
  revision: number;
  mode: "legacy" | "product_allocations";
  rootAvailability?: boolean;
  features: Record<string, boolean>;
  limits: Record<string, number>;
  composition: unknown[] | null;
};
export type ControlTenant = {
  id: string;
  name: string;
  slug: string;
  status: string;
  root: boolean;
  migrated: boolean;
  policy?: ControlPolicy | null;
  mutationsEnabled?: boolean;
};
export const controlApi = {
  capabilities: () =>
    apiRequest<{ permissions: string[]; mutationsEnabled: boolean }>(
      "/platform/control/capabilities",
    ),
  list: (page: number) =>
    apiRequest<{ items: ControlTenant[]; total: number }>(
      `/platform/control/tenants?page=${page}&pageSize=25`,
    ),
  detail: (id: string) =>
    apiRequest<ControlTenant>(`/platform/control/tenants/${encodeURIComponent(id)}`),
  create: (body: unknown) =>
    apiRequest("/platform/control/tenants", { method: "POST", body: JSON.stringify(body) }),
  policy: (id: string, body: unknown) =>
    apiRequest(`/platform/control/tenants/${encodeURIComponent(id)}/entitlements`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  importLegacy: (id: string) =>
    apiRequest(`/platform/control/tenants/${encodeURIComponent(id)}/entitlements/import-legacy`, {
      method: "POST",
    }),
  transition: (id: string, action: string, body: unknown) =>
    apiRequest(`/platform/control/tenants/${encodeURIComponent(id)}/${action}`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
};
