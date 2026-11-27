import { describe, it, expect } from "vitest";
import { canAccessCentralRoute, hasCentralAccess, centralHome } from "./central-module";
describe("Central inside Root navigation", () => {
  it("requires an explicit server grant, regardless of tenant administrator role", () => {
    expect(hasCentralAccess(["roles.read"])).toBe(false);
    expect(canAccessCentralRoute("/admin", ["platform.tenants.read"])).toBe(false);
  });
  it("never accepts a portal context", () =>
    expect(hasCentralAccess(["central.access"], "customer_portal")).toBe(false));
  it("preserves all deep links under their corresponding profile grant", () => {
    const p = ["central.access", "platform.tenants.read"];
    expect(canAccessCentralRoute("/admin/tenants/id", p)).toBe(true);
    expect(canAccessCentralRoute("/admin/configuracoes", p)).toBe(false);
    expect(canAccessCentralRoute("/administrator", p)).toBe(false);
  });
  it("opens plans for a profile limited to plans instead of a forbidden dashboard", () => {
    const p = ["central.access", "platform.plans.read"];
    expect(centralHome(p)).toBe("/assinaturas/produtos");
    expect(canAccessCentralRoute("/admin", p)).toBe(false);
  });
  it("removing Central revokes every internal route", () => {
    expect(canAccessCentralRoute("/admin/tenants", ["platform.tenants.read"])).toBe(false);
  });
  it("keeps legacy invoice readers and admits explicitly granted ledger readers without expanding other Central routes", () => {
    expect(
      canAccessCentralRoute("/assinaturas/financeiro", [
        "central.access",
        "platform.subscriptions.read",
      ]),
    ).toBe(true);
    expect(
      canAccessCentralRoute("/assinaturas/financeiro", ["central.access", "platform.finance.read"]),
    ).toBe(true);
    expect(canAccessCentralRoute("/assinaturas/financeiro", ["platform.finance.read"])).toBe(false);
    expect(canAccessCentralRoute("/assinaturas", ["central.access", "platform.finance.read"])).toBe(
      false,
    );
  });
});

it("uses the section control for both current and legacy configuration links", () => {
  for (const path of [
    "/configuracoes/plataforma",
    "/assinaturas/configuracoes",
    "/admin/configuracoes",
  ]) {
    expect(canAccessCentralRoute(path, ["central.access", "platform.settings.update"])).toBe(true);
    expect(
      canAccessCentralRoute(path, [
        "central.access",
        "platform.settings.read",
        "platform.audit.read",
      ]),
    ).toBe(false);
  }
  expect(
    canAccessCentralRoute("/assinaturas/tenants", ["central.access", "platform.settings.update"]),
  ).toBe(false);
});
