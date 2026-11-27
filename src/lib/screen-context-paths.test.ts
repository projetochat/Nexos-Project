import { it, expect } from "vitest";
import { screenContextTarget } from "./screen-context-paths";
import { menuItemId } from "./menu-item-id";
import { parseMenuLayout } from "./menu-layout";
import { canAccessTenantRoute } from "./session";
it.each([
  [
    "/cadastros/empresa",
    { tab: "elementos" },
    "/configuracoes/geral",
    { tab: "dicionario-elementos" },
  ],
  ["/cadastros/empresa", { tab: "plataforma" }, "/configuracoes/assinaturas", { tab: "platform" }],
  [
    "/assinaturas/configuracoes",
    { tab: "licencas" },
    "/configuracoes/assinaturas",
    { tab: "licencas" },
  ],
  [
    "/assinaturas/configuracoes",
    { tab: "monitoramento" },
    "/configuracoes/assinaturas",
    { tab: "monitoramento" },
  ],
  ["/assinaturas/configuracoes", { tab: "log" }, "/configuracoes/assinaturas", { tab: "log" }],
  [
    "/assinaturas/configuracoes",
    { tab: "auditoria" },
    "/configuracoes/assinaturas",
    { tab: "auditoria" },
  ],
  ["/cadastros/assinaturas", { tab: "products" }, "/cadastros/assinaturas-produtos", {}],
  ["/cadastros/assinaturas", { tab: "plans" }, "/cadastros/assinaturas-planos", {}],
  [
    "/configuracoes/controle-numeracao",
    { module: "CHAT" },
    "/configuracoes/chat",
    { tab: "chat-numbering" },
  ],
  [
    "/configuracoes/controle-numeracao",
    { module: "TICKET" },
    "/configuracoes/chamados",
    { tab: "ticket-numbering" },
  ],
])("canonicalizes screen context %s", (path, search, target, expectedSearch) => {
  expect(screenContextTarget(path, search)).toEqual({ to: target, search: expectedSearch ?? {} });
});
it("keeps technical filters and record selectors unchanged", () => {
  expect(
    screenContextTarget("/cadastros/empresa", {
      tab: "plataforma",
      customerId: "c",
      search: "abc",
    }),
  ).toEqual({
    to: "/configuracoes/assinaturas",
    search: { customerId: "c", search: "abc", tab: "platform" },
  });
  expect(screenContextTarget("/cadastros/clientes", { customerId: "c" })).toEqual({
    to: "/cadastros/clientes",
    search: { customerId: "c" },
  });
});
it("migrates stored menu context IDs without losing grouping or hidden state", () => {
  const layout = parseMenuLayout(
    JSON.stringify({
      groups: [
        { id: "a", title: "Chat", items: ["/configuracoes/controle-numeracao?module=CHAT"] },
      ],
      hidden: ["/cadastros/assinaturas?tab=plans"],
    }),
  );
  expect(layout?.groups[0].items).toEqual(["/configuracoes/chat?tab=chat-numbering"]);
  expect(layout?.hidden).toEqual(["/cadastros/assinaturas-planos"]);
  expect(menuItemId({ to: "/cadastros/assinaturas", search: { tab: "products" } })).toBe(
    "/cadastros/assinaturas-produtos",
  );
});
it("preserves module and permission gates on new operational routes", () => {
  expect(
    canAccessTenantRoute("/cadastros/assinaturas-produtos", ["subscriptions.products.read"], {
      subscriptions: true,
    }),
  ).toBe(true);
  expect(
    canAccessTenantRoute("/cadastros/assinaturas-produtos", ["platform.clients.read"], {
      subscriptions: true,
    }),
  ).toBe(false);
  expect(
    canAccessTenantRoute("/cadastros/assinaturas-planos", ["subscriptions.plans.read"], {
      subscriptions: false,
    }),
  ).toBe(false);
});

it("does not interpret inherited object keys as screen contexts", () => {
  for (const tab of ["__proto__", "constructor", "toString"])
    expect(screenContextTarget("/assinaturas/configuracoes", { tab })).toEqual({
      to: "/assinaturas/configuracoes",
      search: { tab },
    });
});

it("preserves saved access-profile shortcuts and editor selectors across the route rename", () => {
  expect(screenContextTarget("/cadastros/perfis", { edit: "role-a", tab: "acessos" })).toEqual({
    to: "/cadastros/perfis-acesso",
    search: { edit: "role-a", tab: "acessos" },
  });
  const layout = parseMenuLayout(
    JSON.stringify({
      groups: [{ id: "profiles", title: "Cadastros", items: ["/cadastros/perfis"] }],
      hidden: ["/cadastros/perfis?tab=acessos"],
    }),
  );
  expect(layout?.groups[0].items).toEqual(["/cadastros/perfis-acesso"]);
  expect(layout?.hidden).toEqual(["/cadastros/perfis-acesso?tab=acessos"]);
  for (const path of ["/cadastros/perfis", "/cadastros/perfis-acesso"]) {
    expect(canAccessTenantRoute(path, ["roles.read"], { chat: true })).toBe(true);
    expect(canAccessTenantRoute(path, [], { chat: true })).toBe(false);
  }
});
