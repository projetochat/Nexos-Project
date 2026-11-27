import { it, expect } from "vitest";
import { settingsGroups, settingsContextUnavailable } from "./settings-catalog";
const modules = { chat: true, tickets: true, telemetry: true, subscriptions: true };
const user = {
  roleKey: "tenant_admin",
  permissions: [
    "settings.manage",
    "chat.configure",
    "tickets.configure",
    "telemetry.settings.configure",
    "contacts.read",
    "central.access",
    "platform.settings.read",
    "platform.settings.update",
    "platform.plans.read",
    "platform.audit.read",
    "platform.system.health.read",
    "telemetry.read",
    "telemetry.configure",
  ],
};
it("groups each existing settings context by its module without duplicate contexts", () => {
  const groups = settingsGroups(user, modules);
  expect(groups.map((x) => x.title)).toEqual([
    "Geral",
    "Chat",
    "Chamados",
    "Telemetria",
    "Assinaturas",
  ]);
  const entries = groups.flatMap((x) => x.entries);
  expect(new Set(entries.map((x) => x.id)).size).toBe(entries.length);
  expect(entries.find((x) => x.id === "dictionary")?.to).toBe("/configuracoes/geral");
  expect(
    groups.find((x) => x.id === "chat")!.entries.find((x) => x.id === "chat-numbering")?.to,
  ).toBe("/configuracoes/chat");
  expect(groups.find((x) => x.id === "tickets")!.entries[0].to).toBe("/configuracoes/chamados");
});
it("preserves shared settings when optional modules are disabled", () => {
  const groups = settingsGroups(
    {
      permissions: [
        "settings.manage",
        "chat.configure",
        "tickets.configure",
        "telemetry.settings.configure",
        "contacts.read",
      ],
    },
    { chat: false, tickets: false, telemetry: false },
  );
  expect(groups.map((x) => x.id)).toEqual(["general"]);
  expect(groups.flatMap((x) => x.entries).some((x) => x.id === "case")).toBe(true);
});
it("never exposes root dictionary or platform settings to ordinary tenants or portals", () => {
  const entries = settingsGroups(
    {
      roleKey: "tenant_admin",
      permissions: [
        "settings.manage",
        "chat.configure",
        "tickets.configure",
        "telemetry.settings.configure",
        "platform.settings.read",
      ],
    },
    modules,
  ).flatMap((x) => x.entries);
  expect(entries.some((x) => ["dictionary", "platform", "licencas", "log"].includes(x.id))).toBe(
    false,
  );
  expect(settingsGroups({ ...user, roleKey: "customer_portal" }, modules)).toEqual([]);
});
it("uses a single root configuration control without promoting readers", () => {
  const entries = settingsGroups(
    { permissions: ["central.access", "platform.settings.read", "platform.audit.read"] },
    { subscriptions: true },
  ).flatMap((x) => x.entries);
  expect(entries).toEqual([]);
  expect(
    settingsGroups(
      { permissions: ["central.access", "platform.settings.update"] },
      { subscriptions: true },
    )
      .flatMap((x) => x.entries)
      .map((x) => x.id),
  ).toEqual(["platform", "licencas", "monitoramento", "log", "auditoria"]);
  expect(
    settingsGroups(user, { chat: false, tickets: false, telemetry: false }).some((x) =>
      ["chat", "tickets", "telemetry"].includes(x.id),
    ),
  ).toBe(false);
});
it("searches accents, context descriptions and module titles", () => {
  const groups = settingsGroups(user, modules, "numeracao");
  expect(groups.flatMap((x) => x.entries).map((x) => x.id)).toEqual([
    "chat-numbering",
    "ticket-numbering",
  ]);
  expect(settingsGroups(user, modules, "inexistente")).toEqual([]);
});

it("blocks direct legacy module settings links while preserving shared configuration access", () => {
  for (const path of ["/configuracoes/chat", "/configuracoes/integracoes"]) {
    expect(settingsContextUnavailable(path, {}, {})).toBe(true);
    expect(settingsContextUnavailable(path, {}, modules)).toBe(false);
  }
  expect(
    settingsContextUnavailable(
      "/configuracoes/controle-numeracao",
      { module: "TICKET" },
      { chat: true },
    ),
  ).toBe(true);
  expect(
    settingsContextUnavailable(
      "/configuracoes/controle-numeracao",
      { module: "CHAT" },
      { tickets: true },
    ),
  ).toBe(true);
  expect(settingsContextUnavailable("/configuracoes/geral", {}, {})).toBe(false);
  expect(settingsContextUnavailable("/configuracoes", {}, {})).toBe(false);
  expect(settingsContextUnavailable("/configuracoes/permissoes", {}, {})).toBe(false);
});

it("removes Company and tenant billing from Settings after moving them to the administrator profile", () => {
  expect(
    settingsGroups(user, modules)
      .flatMap((group) => group.entries)
      .some((entry) => ["company", "billing"].includes(entry.id)),
  ).toBe(false);
});

it("uses one General access instead of the retired menu-only access", () => {
  expect(settingsGroups({ permissions: ["menu.configure"] }, {})).toEqual([]);
  expect(
    settingsGroups({ permissions: ["settings.manage"] }, {})
      .flatMap((g) => g.entries)
      .map((e) => e.id),
  ).toEqual(["menu", "case", "fields", "variables"]);
});

it("keeps every settings context under its own route root", () => {
  expect(
    settingsGroups(user, modules)
      .flatMap((g) => g.entries)
      .every((e) => e.to.startsWith("/configuracoes/")),
  ).toBe(true);
});

it("shows table dictionary only with root and General configuration access", () => {
  const allowed = { ...user, permissions: [...user.permissions, "platform.table_dictionary.read"] };
  expect(
    settingsGroups(allowed, {})
      .flatMap((g) => g.entries)
      .find((e) => e.id === "table-dictionary")?.to,
  ).toBe("/configuracoes/geral");
  for (const missing of ["central.access", "settings.manage"])
    expect(
      settingsGroups(
        { ...allowed, permissions: allowed.permissions.filter((p) => p !== missing) },
        {},
      )
        .flatMap((g) => g.entries)
        .some((e) => e.id === "table-dictionary"),
    ).toBe(false);
});

it("does not expose the removed company permissions screen", () => {
  expect(
    settingsGroups(user, modules)
      .flatMap((g) => g.entries)
      .some((e) => e.id === "permissions" || e.to.includes("empresas-permissoes")),
  ).toBe(false);
});
it("keeps legacy General-only profiles out of every module configuration", () => {
  expect(settingsGroups({ permissions: ["settings.manage"] }, modules).map((g) => g.id)).toEqual([
    "general",
  ]);
});
it("admits an explicit Chat configuration grant without General or other modules", () => {
  expect(settingsGroups({ permissions: ["chat.configure"] }, modules).map((g) => g.id)).toEqual([
    "chat",
  ]);
});
it("does not turn operational telemetry CRUD into configuration access", () => {
  expect(
    settingsGroups({ permissions: ["telemetry.read", "telemetry.configure"] }, modules).some(
      (g) => g.id === "telemetry",
    ),
  ).toBe(false);
  expect(
    settingsGroups({ permissions: ["telemetry.settings.configure"] }, modules).map((g) => g.id),
  ).toEqual(["telemetry"]);
});

it("exposes Chat integrations only with the server-validated root grant", () => {
  const client = { roleKey: "tenant_admin", permissions: ["chat.configure", "settings.manage"] };
  expect(
    settingsGroups(client, modules)
      .flatMap((g) => g.entries)
      .some((e) => e.id === "channels"),
  ).toBe(false);
  expect(
    settingsGroups({ ...client, permissions: [...client.permissions, "central.access"] }, modules)
      .flatMap((g) => g.entries)
      .some((e) => e.id === "channels"),
  ).toBe(true);
});

it("launches every settings card directly on a canonical section with its tab", () => {
  const full = { ...user, permissions: [...user.permissions, "platform.table_dictionary.read"] };
  for (const group of settingsGroups(full, modules)) {
    for (const entry of group.entries) {
      expect([
        "/configuracoes/geral",
        "/configuracoes/chat",
        "/configuracoes/chamados",
        "/configuracoes/telemetria",
        "/configuracoes/assinaturas",
      ]).toContain(entry.to);
      expect(entry.search?.tab).toBeTruthy();
    }
  }
});

it("orders General launcher cards Menu, Registration defaults, Additional fields", () => {
  expect(
    settingsGroups(user, modules)
      .find((group) => group.id === "general")!
      .entries.slice(0, 3)
      .map((entry) => entry.id),
  ).toEqual(["menu", "case", "fields"]);
});

it("places Variables in General with General and contacts grants even without Chat", () => {
  const groups = settingsGroups({ permissions: ["settings.manage", "contacts.read"] }, {});
  expect(
    groups.find((g) => g.id === "general")?.entries.find((e) => e.id === "variables")?.to,
  ).toBe("/configuracoes/geral");
  expect(settingsContextUnavailable("/configuracoes/variaveis", {}, {})).toBe(false);
  expect(
    settingsGroups({ permissions: ["chat.configure", "contacts.read"] }, { chat: true })
      .flatMap((g) => g.entries)
      .some((e) => e.id === "variables"),
  ).toBe(false);
});
it("offers Clientes em Espera to root and customer tenants only with Chat configuration access", () => {
  for (const permissions of [["chat.configure"], ["chat.configure", "central.access"]]) {
    const entry = settingsGroups({ roleKey: "tenant_admin", permissions }, { chat: true })
      .flatMap((g) => g.entries)
      .find((e) => e.id === "waiting");
    expect(entry?.to).toBe("/configuracoes/chat");
    expect(entry?.search?.tab).toBe("waiting");
  }
  expect(
    settingsGroups({ permissions: ["settings.manage"] }, { chat: true })
      .flatMap((g) => g.entries)
      .some((e) => e.id === "waiting"),
  ).toBe(false);
  expect(
    settingsGroups({ permissions: ["chat.configure"] }, { chat: false })
      .flatMap((g) => g.entries)
      .some((e) => e.id === "waiting"),
  ).toBe(false);
});
it("keeps queues inside Chat presentation rather than a separate tab", () => {
  const ids = settingsGroups({ permissions: ["chat.configure"] }, { chat: true })
    .find((g) => g.id === "chat")!
    .entries.map((e) => e.id);
  expect(ids).toContain("waiting");
  expect(ids).not.toContain("queues");
});
