import { describe, expect, it } from "vitest";
import {
  canAccessTenantRoute,
  canAccessSessionRoute,
  CUSTOMER_PORTAL_DASHBOARD_PATH,
  CUSTOMER_PORTAL_TICKETS_PATH,
  currentRoleHome,
  homeForSession,
  loginPathForRoleKey,
  tenantHomeForPermissions,
} from "./session";

describe("tenant permission navigation", () => {
  it("authorizes a module and its nested routes only through its read permission", () => {
    expect(canAccessTenantRoute("/atendentes", ["users.read"])).toBe(true);
    expect(canAccessTenantRoute("/inbox/conversation-1", ["conversations.read"])).toBe(true);
    expect(canAccessTenantRoute("/atendentes", ["conversations.read"])).toBe(false);
  });

  it("keeps profile and help available but fails closed for an unmapped route", () => {
    expect(canAccessTenantRoute("/perfil", [])).toBe(true);
    expect(canAccessTenantRoute("/ajuda", [])).toBe(true);
    expect(canAccessTenantRoute("/modulo-nao-mapeado", ["users.read"])).toBe(false);
  });

  it("selects the first permitted route in universal navigation order", () => {
    expect(tenantHomeForPermissions(["users.read"])).toBe("/atendentes");
    expect(tenantHomeForPermissions(["conversations.read", "dashboard.read"])).toBe("/");
    expect(tenantHomeForPermissions(["roles.read", "users.read"])).toBe("/atendentes");
    expect(tenantHomeForPermissions([])).toBe("/perfil");
  });

  it("blocks optional modules disabled for the tenant", () => {
    expect(
      canAccessTenantRoute("/campanhas", ["campaigns.read"], { chat: false, campaigns: false }),
    ).toBe(false);
    expect(canAccessTenantRoute("/chamados/ticket-1", ["tickets.read"], { tickets: false })).toBe(
      false,
    );
    expect(canAccessTenantRoute("/clientes", ["contacts.read"], { tickets: false })).toBe(true);
    expect(canAccessTenantRoute("/chamados", ["tickets.read"], { tickets: true })).toBe(true);
    expect(canAccessTenantRoute("/clientes", ["contacts.read"], { tickets: true })).toBe(true);
  });

  it("keeps shared Customers independent of modules without bypassing permissions or portal scope", () => {
    const modules = { chat: false, campaigns: false, tickets: false };
    expect(canAccessTenantRoute("/clientes", ["contacts.read"], modules)).toBe(true);
    expect(canAccessTenantRoute("/clientes/customer-a", ["contacts.read"], modules)).toBe(true);
    expect(canAccessTenantRoute("/clientes", ["tickets.read"], modules)).toBe(false);
    expect(canAccessTenantRoute("/clientes", [], modules)).toBe(false);
    expect(canAccessSessionRoute("/clientes", "customer_portal", ["contacts.read"], modules)).toBe(
      false,
    );
    expect(canAccessSessionRoute("/clientes", "agent", ["contacts.read"], modules)).toBe(true);
    expect(tenantHomeForPermissions(["contacts.read"], modules)).toBe("/contatos");
  });

  it("uses permissions for every tenant role and preserves the platform admin home", () => {
    expect(currentRoleHome("operator", ["roles.read"])).toBe("/perfis");
    expect(currentRoleHome("supervisor", ["conversations.read"])).toBe("/chat");
    expect(currentRoleHome("admin", ["users.read"])).toBe("/atendentes");
    expect(currentRoleHome("super_admin", ["dashboard.read"])).toBe("/admin");
    expect(currentRoleHome(undefined, ["dashboard.read"])).toBe("/login");
  });

  it("returns each authentication audience to its own login", () => {
    expect(loginPathForRoleKey("customer_portal")).toBe("/login/portal-cliente");
    expect(loginPathForRoleKey("tenant_admin")).toBe("/login");
    expect(loginPathForRoleKey("platform_admin")).toBe("/login");
    expect(loginPathForRoleKey()).toBe("/login");
  });

  it("isolates the customer portal tickets route from the internal tickets route", () => {
    expect(
      canAccessSessionRoute(CUSTOMER_PORTAL_TICKETS_PATH, "customer_portal", ["tickets.read"], {
        tickets: true,
      }),
    ).toBe(true);
    expect(canAccessSessionRoute("/chamados", "customer_portal", ["tickets.read"])).toBe(false);
    expect(canAccessSessionRoute(CUSTOMER_PORTAL_TICKETS_PATH, "agent", ["tickets.read"])).toBe(
      false,
    );
    expect(canAccessSessionRoute("/chamados", "agent", ["tickets.read"])).toBe(true);
    expect(homeForSession("customer_portal", ["tickets.read"])).toBe(CUSTOMER_PORTAL_TICKETS_PATH);
    expect(
      canAccessSessionRoute(
        CUSTOMER_PORTAL_DASHBOARD_PATH,
        "customer_portal",
        ["tickets.read"],
        { tickets: true },
        "FULL_ACCESS",
      ),
    ).toBe(true);
    expect(
      canAccessSessionRoute(
        CUSTOMER_PORTAL_DASHBOARD_PATH,
        "customer_portal",
        ["tickets.read"],
        { tickets: true },
        "MANAGER",
      ),
    ).toBe(false);
    expect(homeForSession("customer_portal", ["tickets.read"], undefined, "FULL_ACCESS")).toBe(
      CUSTOMER_PORTAL_DASHBOARD_PATH,
    );
  });
});

// D-014: Chat is optional; shared tenant administration and Tickets remain independent.
it.each([
  ["/inbox/conversation-a", "conversations.read"],
  ["/filas", "conversations.read"],
  ["/historico", "history.read"],
  ["/grupos", "groups.read"],
  ["/etiquetas", "chat.tags.read"],
  ["/mensagens-rapidas", "chat.quick_replies.read"],
  ["/agendamentos", "schedules.read"],
  ["/chatbot", "bot_flows.read"],
  ["/automacoes", "automations.read"],
])("blocks Chat-only route %s even when its read permission is present", (route, permission) => {
  expect(canAccessTenantRoute(route, [permission], { chat: false })).toBe(false);
  // Automações remains unavailable to customer tenants even with Chat enabled.
  expect(canAccessTenantRoute(route, [permission], { chat: true })).toBe(route !== "/automacoes");
  expect(canAccessTenantRoute(route, [permission], {})).toBe(route !== "/automacoes");
});
it.each([
  ["/contatos", "contacts.read"],
  ["/departamentos", "departments.read"],
  ["/atendentes", "users.read"],
  ["/perfis", "roles.read"],
  ["/agente-ia", "ai_agents.read"],
  ["/chamados", "tickets.read"],
  ["/", "dashboard.read"],
])("preserves shared route %s when Chat is disabled", (route, permission) => {
  expect(canAccessTenantRoute(route, [permission], { chat: false, tickets: true })).toBe(true);
});
it("requires Chat for Campaigns Connections and chooses a reachable home", () => {
  expect(
    canAccessTenantRoute("/instancias", ["connections.read"], { chat: false, campaigns: false }),
  ).toBe(false);
  expect(
    canAccessTenantRoute("/instancias", ["connections.read"], { chat: false, campaigns: true }),
  ).toBe(false);
  expect(
    tenantHomeForPermissions(["conversations.read", "tickets.read"], {
      chat: false,
      tickets: true,
    }),
  ).toBe("/chamados");
  expect(tenantHomeForPermissions(["conversations.read"], { chat: false })).toBe("/perfil");
});

it("autoriza rotas explícitas de dashboards somente com módulo e permissão correspondentes", () => {
  for (const [path, permission, module] of [
    ["/dashboard-chat", "dashboard.read", "chat"],
    ["/dashboard-chamados", "tickets.dashboard.read", "tickets"],
    ["/dashboard-assinaturas", "subscriptions.dashboard.read", "subscriptions"],
  ] as const) {
    expect(canAccessSessionRoute(path, "agent", [permission], { [module]: true })).toBe(true);
    expect(canAccessSessionRoute(path, "agent", [permission], { [module]: false })).toBe(false);
    expect(canAccessSessionRoute(path, "agent", [], { [module]: true })).toBe(false);
    expect(canAccessSessionRoute(path, "customer_portal", [permission], { [module]: true })).toBe(
      false,
    );
  }
  expect(canAccessSessionRoute("/dashboard-admin", "agent", ["central.access"])).toBe(false);
  expect(
    canAccessSessionRoute("/dashboard-admin", "agent", [
      "central.access",
      "platform.dashboard.read",
    ]),
  ).toBe(true);
});
it("preserves Central product grants on the shared canonical path", () => {
  expect(
    canAccessSessionRoute(
      "/cadastros/assinaturas-produtos",
      "tenant_admin",
      ["central.access", "platform.plans.read"],
      { subscriptions: false },
    ),
  ).toBe(true);
  expect(
    canAccessSessionRoute(
      "/cadastros/assinaturas-produtos",
      "tenant_admin",
      ["central.access", "subscriptions.products.read"],
      { subscriptions: true },
    ),
  ).toBe(false);
});

it("uses the root landing as home for Tickets or Subscriptions dashboard access", () => {
  expect(tenantHomeForPermissions(["tickets.dashboard.read"], { tickets: true })).toBe("/");
  expect(tenantHomeForPermissions(["subscriptions.dashboard.read"], { subscriptions: true })).toBe(
    "/",
  );
  expect(canAccessSessionRoute("/", "agent", [], {})).toBe(true);
  expect(canAccessSessionRoute("/", "customer_portal", ["dashboard.read"], { chat: true })).toBe(
    false,
  );
});
it.each([
  ["/chamados/clientes", "tickets"],
  ["/assinaturas/clientes", "subscriptions"],
] as const)("gates the shared customers at %s by contacts.read and the module", (path, module) => {
  expect(canAccessSessionRoute(path, "agent", ["contacts.read"], { [module]: true })).toBe(true);
  expect(
    canAccessSessionRoute(path, "agent", ["tickets.read", "subscriptions.contracts.read"], {
      [module]: true,
    }),
  ).toBe(false);
  expect(canAccessSessionRoute(path, "agent", ["contacts.read"], { [module]: false })).toBe(false);
  expect(
    canAccessSessionRoute(path, "customer_portal", ["contacts.read"], { [module]: true }),
  ).toBe(false);
});

it("admits the Campaigns screen through Chat without a separate Campaign module flag", () => {
  expect(
    canAccessTenantRoute("/chat/campanhas", ["campaigns.read"], { chat: true, campaigns: false }),
  ).toBe(true);
  expect(canAccessTenantRoute("/chat/campanhas", [], { chat: true, campaigns: true })).toBe(false);
  expect(
    canAccessTenantRoute("/chat/campanhas", ["campaigns.read"], { chat: false, campaigns: true }),
  ).toBe(false);
});
