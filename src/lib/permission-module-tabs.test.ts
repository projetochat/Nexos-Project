import { it, expect } from "vitest";
import { permissionModuleTabs, unifiedGeneralChatPermissionGroups } from "./permission-module-tabs";
import { modulePermissionGroups } from "@/hooks/use-tenant-entitlements";
const groups = [
  {
    title: "Misturado",
    tab: "chat",
    items: [{ id: "contacts.read" }, { id: "conversations.read" }, { id: "menu.configure" }],
  },
  {
    title: "Chamados",
    tab: "chamados",
    items: [{ id: "tickets.dashboard.read" }, { id: "tickets.dashboard.configure" }],
  },
  { title: "Comercial", tab: "administracao", items: [{ id: "subscriptions.products.read" }] },
  {
    title: "Central",
    tab: "administracao",
    items: [{ id: "central.access" }, { id: "platform.dashboard.read" }],
  },
];
it("separa Geral, Chat e módulos sem perder ou duplicar permissões", () => {
  const tabs = permissionModuleTabs(groups);
  expect(tabs.map((tab) => tab.label)).toEqual([
    "Geral",
    "Chat",
    "Chamados",
    "Assinaturas",
    "Central",
  ]);
  expect(tabs[0].groups.flatMap((g) => g.items.map((i) => i.id))).toEqual([
    "contacts.read",
    "menu.configure",
  ]);
  expect(tabs[1].groups[0].items.map((i) => i.id)).toEqual(["conversations.read"]);
  expect(tabs.flatMap((t) => t.groups.flatMap((g) => g.items.map((i) => i.id))).sort()).toEqual(
    groups.flatMap((g) => g.items.map((i) => i.id)).sort(),
  );
  expect(groups[0].items).toHaveLength(3);
});
it("não recria módulos removidos pelo filtro de licenciamento", () => {
  const allowed = modulePermissionGroups(groups, {
    chat: false,
    campaigns: false,
    tickets: false,
    subscriptions: false,
  });
  expect(permissionModuleTabs(allowed).map((tab) => tab.id)).toEqual(["geral", "central"]);
});
it("mantém permissões do Agente de IA para tenant com Chat e sem Chamados", () => {
  const allowed = modulePermissionGroups(
    [{ title: "Agente de IA", tab: "administracao", items: [{ id: "ai_agents.read" }] }],
    { chat: true, campaigns: true, tickets: false, subscriptions: false },
  );
  expect(allowed.flatMap((group) => group.items.map((item) => item.id))).toEqual([
    "ai_agents.read",
  ]);
});
it("separa cadastro universal de IA em Geral, campanha em Chat e telemetria", () => {
  expect(
    permissionModuleTabs([
      {
        title: "Config",
        tab: "administracao",
        items: [{ id: "campaigns.read" }, { id: "ai_agents.read" }, { id: "telemetry.read" }],
      },
    ]).map((t) => t.label),
  ).toEqual(["Geral", "Chat", "Telemetria"]);
  expect(permissionModuleTabs([])).toEqual([]);
});

it("places Dashboard first inside each matching module", () => {
  const result = permissionModuleTabs([
    { title: "Chamados", tab: "chamados", items: [{ id: "tickets.read" }] },
    { title: "Dashboard · Chamados", tab: "chamados", items: [{ id: "tickets.dashboard.read" }] },
    { title: "Produtos", tab: "assinaturas", items: [{ id: "subscriptions.products.read" }] },
    {
      title: "Dashboard · Assinaturas",
      tab: "assinaturas",
      items: [{ id: "subscriptions.dashboard.read" }],
    },
    { title: "Central", tab: "administracao", items: [{ id: "central.access" }] },
    {
      title: "Dashboard · Admin",
      tab: "administracao",
      items: [{ id: "platform.dashboard.read" }],
    },
  ]);
  expect(result.find((module) => module.id === "chamados")?.groups[0].title).toBe(
    "Dashboard · Chamados",
  );
  expect(result.find((module) => module.id === "assinaturas")?.groups[0].title).toBe(
    "Dashboard · Assinaturas",
  );
  expect(result.find((module) => module.id === "central")?.groups[0].title).toBe(
    "Dashboard · Admin",
  );
});

it("prioriza Dashboard em todas as subabas preservando a ordem dos demais grupos", () => {
  const entries = [
    ["chat", "conversations.read", "dashboard.read"],
    ["chamados", "tickets.read", "tickets.dashboard.read"],
    ["assinaturas", "subscriptions.products.read", "subscriptions.dashboard.read"],
    ["administracao", "central.access", "platform.dashboard.read"],
    ["telemetria", "telemetry.read", "telemetry.dashboard.read"],
  ];
  const catalog = entries.flatMap(([tab, normal, dashboard]) => [
    { title: `${tab} A`, tab, items: [{ id: normal }] },
    { title: `${tab} B`, tab, items: [{ id: normal }] },
    { title: `Dashboard ${tab}`, tab, items: [{ id: dashboard }] },
  ]);
  const before = JSON.stringify(catalog);
  for (const module of permissionModuleTabs(catalog)) {
    expect(module.groups[0].title).toMatch(/^Dashboard /);
    expect(module.groups.slice(1).map((group) => group.title.slice(-1))).toEqual(["A", "B"]);
  }
  expect(JSON.stringify(catalog)).toBe(before);
});

it("orders access groups by default sidebar screens and leaves grants untouched", () => {
  const entries = [
    ["Perfis", "roles.read"],
    ["Atendentes", "users.read"],
    ["Configurações", "settings.manage"],
    ["Departamentos", "departments.read"],
    ["Contatos", "contacts.read"],
    ["Instâncias", "connections.read"],
    ["Bot", "bot_flows.read"],
    ["Agendamentos", "schedules.read"],
    ["Campanhas", "campaigns.read"],
    ["Chat", "conversations.read"],
  ].map(([title, id]) => ({ title, tab: "chat", items: [{ id }] }));
  const result = permissionModuleTabs(entries);
  expect(
    result.find((module) => module.id === "geral")?.groups.map((group) => group.title),
  ).toEqual(["Contatos", "Departamentos", "Atendentes", "Perfis", "Configurações"]);
  expect(result.find((module) => module.id === "chat")?.groups.map((group) => group.title)).toEqual(
    ["Chat", "Campanhas", "Agendamentos", "Bot", "Instâncias"],
  );
  expect(
    result
      .flatMap((module) => module.groups.flatMap((group) => group.items.map((item) => item.id)))
      .sort(),
  ).toEqual(entries.map((group) => group.items[0].id).sort());
});

it("unifies Geral and Chat sections in sidebar order without losing shared grants", () => {
  const catalog = [
    { title: "Instâncias", tab: "chat", items: [{ id: "connections.read" }] },
    { title: "Agendamentos", tab: "chat", items: [{ id: "schedules.read" }] },
    { title: "Histórico de Conversas", tab: "chat", items: [{ id: "history.read" }] },
    { title: "Contatos", tab: "geral", items: [{ id: "contacts.read" }] },
    { title: "Chat", tab: "chat", items: [{ id: "conversations.read" }] },
    {
      title: "Grupo compartilhado",
      tab: "chat",
      items: [{ id: "contacts.update" }, { id: "connections.read" }],
    },
  ];
  const unified = unifiedGeneralChatPermissionGroups(catalog);
  expect(unified.map(({ title }) => title)).toEqual([
    "Chat",
    "Histórico de Conversas",
    "Agendamentos",
    "Contatos",
    "Grupo compartilhado",
    "Instâncias",
  ]);
  expect(
    unified.find(({ title }) => title === "Grupo compartilhado")?.items.map(({ id }) => id),
  ).toEqual(["contacts.update", "connections.read"]);
  expect(unified.flatMap(({ items }) => items.map(({ id }) => id)).sort()).toEqual(
    catalog.flatMap(({ items }) => items.map(({ id }) => id)).sort(),
  );
});

it("matches the Chat-only sidebar order and keeps history inside Chat", () => {
  const catalog = [
    { title: "Instâncias", tab: "chat", items: [{ id: "connections.read" }] },
    { title: "Agente de IA", tab: "administracao", items: [{ id: "ai_agents.read" }] },
    { title: "Configurações", tab: "administracao", items: [{ id: "settings.manage" }] },
    { title: "Dashboard · Chat", tab: "chat", items: [{ id: "dashboard.read" }] },
    { title: "Chat", tab: "chat", items: [{ id: "conversations.read" }, { id: "history.read" }] },
    { title: "Campanhas do Chat", tab: "chat", items: [{ id: "campaigns.read" }] },
    { title: "Agendamentos", tab: "chat", items: [{ id: "schedules.read" }] },
    { title: "Contatos", tab: "geral", items: [{ id: "contacts.read" }] },
    { title: "Gerenciar Grupos", tab: "chat", items: [{ id: "groups.read" }] },
    { title: "Departamentos", tab: "geral", items: [{ id: "departments.read" }] },
    { title: "Etiquetas", tab: "chat", items: [{ id: "chat.tags.read" }] },
    { title: "Mensagens Rápidas", tab: "chat", items: [{ id: "chat.quick_replies.read" }] },
    { title: "Fluxo de Bot", tab: "chat", items: [{ id: "bot_flows.read" }] },
    { title: "Automações", tab: "chat", items: [{ id: "automations.read" }] },
    { title: "Usuários/Atendentes", tab: "geral", items: [{ id: "users.read" }] },
    { title: "Perfil de Acesso", tab: "geral", items: [{ id: "roles.read" }] },
  ];
  expect(unifiedGeneralChatPermissionGroups(catalog).map(({ title }) => title)).toEqual([
    "Dashboards",
    "Chat",
    "Campanhas",
    "Agendamentos",
    "Contatos",
    "Gerenciar Grupos",
    "Departamentos",
    "Etiquetas",
    "Mensagens Rápidas",
    "Fluxo de Bot",
    "Atendentes",
    "Perfis de Acesso",
    "Instâncias",
    "Agente de IA",
    "Configurações",
  ]);
  expect(
    unifiedGeneralChatPermissionGroups(catalog)
      .flatMap(({ items }) => items.map(({ id }) => id))
      .sort(),
  ).toEqual(catalog.flatMap(({ items }) => items.map(({ id }) => id)).sort());
});
