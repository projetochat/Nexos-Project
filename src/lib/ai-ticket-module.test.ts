import { it, expect } from "vitest";
import { registrationGroups } from "./registration-catalog";
import { canAccessSessionRoute, isChatOnlyTenantRoute } from "./session";
import { permissionModuleTabs } from "./permission-module-tabs";
import { modulePermissionGroups } from "@/hooks/use-tenant-entitlements";
it("separates the Chat placeholder from the existing Tickets screen without granting access", () => {
  const permissions = ["ai_agents.read"];
  const groups = registrationGroups(permissions, { chat: true, tickets: true });
  expect(
    groups.find((g) => g.id === "chat")?.entries.find((e) => e.title === "Agente de IA")?.to,
  ).toBe("/cadastros/agente-ia");
  expect(
    groups.find((g) => g.id === "tickets")?.entries.find((e) => e.title === "Agente de IA")?.to,
  ).toBe("/chamados/agente-ia");
  expect(
    canAccessSessionRoute("/chamados/agente-ia", "agent", permissions, {
      chat: false,
      tickets: true,
    }),
  ).toBe(true);
  expect(
    canAccessSessionRoute("/chamados/agente-ia", "agent", ["tickets.read"], {
      chat: true,
      tickets: true,
    }),
  ).toBe(false);
  expect(
    canAccessSessionRoute("/chamados/agente-ia", "agent", permissions, {
      chat: true,
      tickets: false,
    }),
  ).toBe(false);
  expect(
    canAccessSessionRoute("/cadastros/agente-ia", "agent", permissions, {
      chat: true,
      tickets: false,
    }),
  ).toBe(true);
  expect(
    canAccessSessionRoute("/cadastros/agente-ia", "agent", permissions, {
      chat: false,
      tickets: true,
    }),
  ).toBe(false);
  expect(isChatOnlyTenantRoute("/cadastros/agente-ia")).toBe(true);
  expect(isChatOnlyTenantRoute("/chamados/agente-ia")).toBe(false);
});
it("lists AI permissions in the Chat access section and hides them when Chat is unavailable", () => {
  const groups = [{ title: "Agente de IA", tab: "chat", items: [{ id: "ai_agents.read" }] }];
  expect(permissionModuleTabs(groups)[0].id).toBe("chat");
  expect(
    modulePermissionGroups(groups, { chat: false, campaigns: false, tickets: true }),
  ).toHaveLength(0);
  expect(
    modulePermissionGroups(groups, { chat: true, campaigns: false, tickets: false }),
  ).toHaveLength(1);
});
