import { describe, expect, it } from "vitest";
import {
  canAccessRegistrations,
  registrationGroups,
  isIndependentRegistrationRoute,
} from "./registration-catalog";
import { canAccessSessionRoute } from "./session";
import { modulePermissionGroups, tenantModules } from "@/hooks/use-tenant-entitlements";
describe("shared registration navigation", () => {
  it("keeps customers and contacts available with all modules disabled, without granting configuration access", () => {
    const modules = { chat: false, campaigns: true, tickets: false, subscriptions: false };
    const groups = registrationGroups(["contacts.read"], modules);
    expect(groups.map((g) => g.title)).toEqual(["Geral"]);
    expect(groups[0].entries.map((e) => e.title)).toEqual(["Clientes", "Contatos"]);
    expect(canAccessSessionRoute("/cadastros", "agent", ["contacts.read"], modules)).toBe(true);
    expect(canAccessSessionRoute("/cadastros", "customer_portal", ["contacts.read"], modules)).toBe(
      false,
    );
    expect(canAccessRegistrations([], modules)).toBe(false);
  });
  it("searches accents and restricts specific registrations to modules and assigned permissions", () => {
    const permissions = ["roles.read", "chat.tags.read", "subscriptions.plans.read"];
    const modules = { chat: true, subscriptions: true, tickets: false };
    expect(registrationGroups(permissions, modules, "perfis de acesso")[0].entries[0].to).toBe(
      "/cadastros/perfis-acesso",
    );
    expect(
      registrationGroups(permissions, modules, "assinaturas")[0].entries.map((e) => e.to),
    ).toEqual(["/cadastros/assinaturas-planos"]);
    expect(registrationGroups(permissions, { ...modules, chat: false }, "etiquetas")).toEqual([]);
    expect(registrationGroups(permissions, modules, "Prioridades")).toEqual([]);
  });
  it("exposes only shared pages outside the Chat wizard", () => {
    for (const path of [
      "/dashboard-chamados",
      "/dashboard-assinaturas",
      "/cadastros",
      "/agente-ia",
      "/clientes",
      "/contatos",
      "/cadastros/perfis-acesso",
      "/chamados",
      "/assinaturas",
      "/configuracoes/campos-contato",
    ])
      expect(isIndependentRegistrationRoute(path)).toBe(true);
    for (const path of [
      "/dashboard-chat",
      "/inbox",
      "/instancias",
      "/campanhas",
      "/cadastros-falso",
    ])
      expect(isIndependentRegistrationRoute(path)).toBe(false);
  });
  it("keeps Campaigns as a Chat capability in menus and profiles, even with legacy flags", () => {
    const modules = tenantModules({ chat: false, campaigns: true, tickets: true });
    expect(modules.campaigns).toBe(false);
    expect(
      canAccessSessionRoute("/campanhas", "agent", ["campaigns.read"], {
        ...modules,
        campaigns: true,
      }),
    ).toBe(false);
    expect(
      modulePermissionGroups(
        [
          {
            items: [{ id: "campaigns.read" }, { id: "connections.read" }, { id: "contacts.read" }],
          },
        ],
        { chat: false, campaigns: true, tickets: true },
      ),
    ).toEqual([{ items: [{ id: "contacts.read" }] }]);
  });
});

it("removes the settings-only company, text pattern and ticket numbering shortcuts from registrations", () => {
  const entries = registrationGroups(["settings.manage"], {
    chat: true,
    tickets: true,
    subscriptions: true,
  }).flatMap((group) => group.entries);
  expect(
    entries.some((entry) =>
      ["/cadastros/empresa", "/cadastros/padrao-cadastros"].includes(entry.to),
    ),
  ).toBe(false);
  expect(
    entries.some(
      (entry) =>
        entry.to === "/configuracoes/controle-numeracao" && entry.search?.module === "TICKET",
    ),
  ).toBe(false);
});

it("keeps all registration shortcuts under cadastros and excludes settings-only parameters", () => {
  const entries = registrationGroups(
    [
      "contacts.read",
      "users.read",
      "roles.read",
      "departments.read",
      "chat.tags.read",
      "connections.read",
      "quick_replies.read",
      "groups.read",
      "settings.manage",
      "subscriptions.plans.read",
      "subscriptions.products.read",
    ],
    { chat: true, tickets: true, subscriptions: true },
  ).flatMap((g) => g.entries);
  expect(entries.every((e) => e.to.startsWith("/cadastros/"))).toBe(true);
  expect(
    entries.some((e) =>
      ["Campos Adicionais", "Filas do Chat", "Numeração do Chat"].includes(e.title),
    ),
  ).toBe(false);
});
it("allows the root product entry with its own Central grant without licensing unrelated entries", () => {
  const groups = registrationGroups(
    ["central.access", "platform.plans.read", "subscriptions.plans.read"],
    { subscriptions: false },
  );
  expect(groups.flatMap((g) => g.entries).map((e) => e.to)).toEqual([
    "/cadastros/assinaturas-produtos",
  ]);
});

it("does not present Customers for a Chat-only tenant while retaining Contacts", () => {
  const entries = registrationGroups(["contacts.read"], {
    chat: true,
    tickets: false,
    telemetry: false,
    subscriptions: false,
  }).flatMap((g) => g.entries);
  expect(entries.some((e) => e.to === "/cadastros/clientes")).toBe(false);
  expect(entries.some((e) => e.to === "/cadastros/contatos")).toBe(true);
});
it("uses Atendentes only for Chat-only clients", () => {
  const permissions = ["users.read"];
  expect(
    registrationGroups(permissions, { chat: true })
      .flatMap((g) => g.entries)
      .find((e) => e.to === "/cadastros/atendentes")?.title,
  ).toBe("Atendentes");
  expect(
    registrationGroups(permissions, { chat: true, tickets: true })
      .flatMap((g) => g.entries)
      .find((e) => e.to === "/cadastros/atendentes")?.title,
  ).toBe("Usuários/Atendentes");
});
