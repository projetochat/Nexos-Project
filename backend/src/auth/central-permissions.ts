/** Central is an exclusive Root module. Keys retain the existing API contracts. */
export const CENTRAL_ACCESS = "central.access" as const;
export const CENTRAL_PERMISSIONS = [
  CENTRAL_ACCESS,
  "platform.dashboard.read",
  "platform.dashboard.configure",
  "platform.tenants.read",
  "platform.tenants.create",
  "platform.tenants.update",
  "platform.tenants.suspend",
  "platform.tenants.terminate",
  "platform.plans.read",
  "platform.plans.create",
  "platform.plans.update",
  "platform.plans.archive",
  "platform.subscriptions.read",
  "platform.subscriptions.create",
  "platform.subscriptions.update",
  "platform.subscriptions.cancel",
  "platform.subscriptions.delete",
  "platform.finance.read",
  "platform.finance.update",
  "platform.usage.read",
  "platform.audit.read",
  "platform.impersonation.start",
  "platform.impersonation.stop",
  "platform.system.health.read",
  "platform.table_dictionary.read",
  "platform.settings.read",
  "platform.settings.update",
] as const;
export function isCentralPermission(value: string) {
  return value === CENTRAL_ACCESS || value.startsWith("platform.");
}

export function effectiveCentralPermissions(
  role: { key: string; active?: boolean; permissions: Array<{ permissionId: string }> },
  root: boolean,
) {
  if (!root || role.active === false || role.key === "customer_portal") return [];
  if (role.key === "tenant_admin") return [...CENTRAL_PERMISSIONS];
  const assigned = new Set(role.permissions.map((p) => p.permissionId));
  return CENTRAL_PERMISSIONS.filter((p) => assigned.has(p));
}
