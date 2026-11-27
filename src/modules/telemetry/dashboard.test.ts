import { describe, it, expect } from "vitest";
import {
  defaultTelemetryComponents,
  telemetryComponentData,
  exportTelemetryReport,
} from "@/modules/telemetry/dashboard-data";
import { tenantModules, modulePermissionGroups } from "@/hooks/use-tenant-entitlements";
import { canAccessTenantRoute } from "@/lib/session";
describe("Telemetry module authorization and dashboard", () => {
  it("fails closed until the license is resolved and requires a separate dashboard grant", () => {
    expect(tenantModules({ telemetry: true }, false).telemetry).toBe(false);
    expect(tenantModules({}).telemetry).toBe(false);
    expect(
      canAccessTenantRoute("/dashboard-telemetria", ["telemetry.read"], { telemetry: true }),
    ).toBe(false);
    expect(
      canAccessTenantRoute("/dashboard-telemetria", ["telemetry.dashboard.read"], {
        telemetry: true,
      }),
    ).toBe(true);
    expect(canAccessTenantRoute("/telemetria", ["telemetry.read"], { telemetry: false })).toBe(
      false,
    );
  });
  it("removes telemetry profile controls when the tenant lacks that module", () =>
    expect(
      modulePermissionGroups([{ items: [{ id: "telemetry.read" }, { id: "contacts.read" }] }], {
        chat: false,
        campaigns: false,
        tickets: false,
        telemetry: false,
      })[0].items,
    ).toEqual([{ id: "contacts.read" }]));
  it("uses each saved indicator source, preserving true zero values", () => {
    const component = defaultTelemetryComponents().find((x) => x.groupBy === "total")!;
    expect(telemetryComponentData(component, { total: 0 } as never)).toEqual([
      { nome: "Total ocorrências", total: 0 },
    ]);
    expect(
      telemetryComponentData({ ...component, groupBy: "severity" }, {
        severity: [{ label: "urgent", total: 4 }],
      } as never),
    ).toEqual([{ id: "urgent", nome: "Urgente", total: 4 }]);
  });
  it("exports filtered client aggregates while neutralizing spreadsheet formulas", () => {
    const csv = exportTelemetryReport({
      customers: [
        { label: "=SUM(A1)", total: 2 },
        { label: "Cliente; A", total: 3 },
      ],
    } as never);
    expect(csv).toContain('"\'=SUM(A1)"');
    expect(csv).toContain('"Cliente; A";"3"');
  });
});
