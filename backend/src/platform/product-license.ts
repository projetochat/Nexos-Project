/** Only immutable commercial snapshots establish per-product allocations. */
export function recognizedModuleFeature(
  value: unknown,
): "chat" | "tickets" | "campaigns" | "telemetry" | null {
  return value === "chat" || value === "tickets" || value === "campaigns" || value === "telemetry"
    ? value
    : null;
}
export function readProductLicenses(snapshot: unknown) {
  const products: Array<{
    productId: string;
    productName: string;
    moduleKey: string | null;
    tenantLicense: boolean;
    users: number;
    connections: number;
  }> = [];
  if (snapshot === null || snapshot === undefined) return { legacy: true, products };
  if (!Array.isArray(snapshot)) return { legacy: false, products };
  const ids = new Set<string>();
  const modules = new Set<string>();
  for (const value of snapshot) {
    if (!value || typeof value !== "object") continue;
    const row = value as Record<string, unknown>;
    const moduleKey = recognizedModuleFeature(row.moduleKey);
    if (typeof row.productId !== "string" || !moduleKey || !Array.isArray(row.items)) continue;
    if (ids.has(row.productId) || modules.has(moduleKey)) return { legacy: false, products: [] };
    ids.add(row.productId);
    modules.add(moduleKey);
    let invalid = false;
    const metrics = new Map<string, number>();
    for (const raw of row.items) {
      if (!raw || typeof raw !== "object") {
        invalid = true;
        break;
      }
      const item = raw as Record<string, unknown>;
      if (!["USERS", "CONNECTIONS", "TENANT_LICENSE"].includes(String(item.kind))) continue;
      if (
        !Number.isSafeInteger(item.quantity) ||
        (item.quantity as number) < 0 ||
        metrics.has(String(item.kind))
      ) {
        invalid = true;
        break;
      }
      if (item.kind === "TENANT_LICENSE" && item.quantity !== 1) {
        invalid = true;
        break;
      }
      metrics.set(String(item.kind), item.quantity as number);
    }
    if (!invalid)
      products.push({
        productId: row.productId,
        productName: typeof row.productName === "string" ? row.productName : moduleKey,
        moduleKey,
        tenantLicense: metrics.get("TENANT_LICENSE") === 1,
        users: metrics.get("USERS") ?? 0,
        connections: metrics.get("CONNECTIONS") ?? 0,
      });
  }
  return { legacy: false, products };
}
