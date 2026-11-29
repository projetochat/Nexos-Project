import { it, expect } from "vitest";
import { registrationGroups } from "./registration-catalog";
import { canAccessSessionRoute, isChatOnlyTenantRoute } from "./session";
import { permissionModuleTabs } from "./permission-module-tabs";
import { modulePermissionGroups } from "@/hooks/use-tenant-entitlements";
it("uses one universal registration without creating module permissions", () => {
  const permissions = ["ai_agents.read"];
  for (const modules of [
    { chat: true, tickets: false },
    { chat: false, tickets: true },
  ]) {
    const entries = registrationGroups(permissions, modules).flatMap((g) => g.entries);
    expect(entries.filter((e) => e.to === "/cadastros/agentes-ia")).toHaveLength(1);
    expect(canAccessSessionRoute("/cadastros/agentes-ia", "agent", permissions, modules)).toBe(
      true,
    );
    expect(canAccessSessionRoute("/cadastros/agentes-ia", "agent", ["tickets.read"], modules)).toBe(
      false,
    );
  }
  expect(
    canAccessSessionRoute("/cadastros/agentes-ia", "customer_portal", permissions, {
      chat: true,
      tickets: true,
    }),
  ).toBe(false);
  expect(isChatOnlyTenantRoute("/cadastros/agentes-ia")).toBe(false);
});
it("keeps shared AI grants visible to Tickets-only profiles", () => {
  const groups = [{ title: "Agentes de IA", tab: "chat", items: [{ id: "ai_agents.read" }] }];
  expect(permissionModuleTabs(groups)[0].id).toBe("geral");
  expect(
    modulePermissionGroups(groups, { chat: false, campaigns: false, tickets: true }),
  ).toHaveLength(1);
  expect(
    modulePermissionGroups(groups, { chat: false, campaigns: false, tickets: false }),
  ).toHaveLength(0);
});
