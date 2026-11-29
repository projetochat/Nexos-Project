// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const api = vi.hoisted(() => ({ submit: vi.fn() }));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  createFileRoute: () => () => ({}),
  useNavigate: () => vi.fn(),
}));
vi.mock("@/components/app-shell", () => ({ AppShell: () => null, PageContainer: () => null }));
vi.mock("@/lib/session", () => ({ useSession: () => ({}) }));
vi.mock("@/lib/trixus-api", () => ({ organizationApi: {} }));
import { PerfilForm, OnboardingPerfilForm } from "./perfis";
import { modulePermissionGroups } from "@/hooks/use-tenant-entitlements";
const catalog = [
  {
    title: "Mixed shared group",
    tab: "chat" as const,
    items: [
      { id: "conversations.read", label: "Chat conversation", description: "" },
      { id: "contacts.read", label: "Shared contacts", description: "" },
      { id: "connections.read", label: "Shared connections", description: "" },
    ],
  },
  {
    title: "Tickets",
    tab: "chamados" as const,
    items: [{ id: "tickets.read", label: "Read tickets", description: "" }],
  },
];
let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  api.submit.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Network blocked in isolated module profile test");
    }),
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await React.act(async () => root.unmount());
  host.remove();
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
it("filters Chat per permission without hiding shared items in the same group", () => {
  const filtered = modulePermissionGroups(catalog, { chat: false, campaigns: true, tickets: true });
  expect(filtered.flatMap((group) => group.items.map((item) => item.id))).toEqual([
    "contacts.read",
    "tickets.read",
  ]);
  expect(
    modulePermissionGroups(catalog, { chat: false, campaigns: false, tickets: false }).flatMap(
      (group) => group.items.map((item) => item.id),
    ),
  ).toEqual(["contacts.read"]);
});
it.each([
  "conversations.read",
  "messages.send",
  "leads.read",
  "groups.read",
  "history.read",
  "chat.tags.read",
  "schedules.read",
  "bot_flows.read",
  "automations.read",
])("hides disabled Chat permission %s", (id) => {
  expect(
    modulePermissionGroups(
      [{ title: "Chat", tab: "chat", items: [{ id, label: id, description: "" }] }],
      { chat: false, campaigns: true, tickets: true },
    ),
  ).toEqual([]);
});
it("preserves hidden stored Chat grants when editing only profile identity", async () => {
  const permissionGroups = modulePermissionGroups(catalog, {
    chat: false,
    campaigns: false,
    tickets: true,
  });
  const initial = {
    id: "synthetic-role",
    name: "Perfil sintético",
    active: true,
    permissionIds: ["conversations.read", "messages.send", "tickets.read"],
    metadata: { color: "#123456" },
  } as never;
  await React.act(async () =>
    root.render(
      <PerfilForm
        open
        onClose={() => {}}
        onSubmit={api.submit}
        initial={initial}
        roles={[]}
        connections={[]}
        grantablePermissionIds={["tickets.read"]}
        permissionGroups={permissionGroups}
      />,
    ),
  );
  const name =
    host.querySelector<HTMLInputElement>('input[placeholder="Ex: Atendente Senior"]') ??
    document.querySelector<HTMLInputElement>('input[placeholder="Ex: Atendente Senior"]')!;
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      name,
      "Perfil renomeado",
    );
    name.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const save = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) => button.textContent?.trim() === "Salvar alterações",
  )!;
  await React.act(async () => save.click());
  expect(api.submit).toHaveBeenCalledOnce();
  expect(api.submit.mock.calls[0][0]).toMatchObject({ name: "Perfil renomeado", color: "#123456" });
  expect(new Set(api.submit.mock.calls[0][0].permissionIds)).toEqual(
    new Set(["conversations.read", "messages.send", "tickets.read"]),
  );
});
it("exibe subabas por módulo e mantém as escolhas ao alternar entre elas", async () => {
  const modules = [
    ...catalog,
    {
      title: "Assinaturas",
      tab: "assinaturas" as const,
      items: [{ id: "subscriptions.products.read", label: "Ver produtos", description: "" }],
    },
  ];
  const permissions = modules.flatMap((group) => group.items.map((item) => item.id));
  await React.act(() =>
    root.render(
      <PerfilForm
        open
        onClose={() => {}}
        onSubmit={api.submit}
        initial={
          {
            id: "profile-tabs",
            name: "Perfil modular",
            active: true,
            permissionIds: ["contacts.read", "tickets.read"],
            metadata: { color: "#123456" },
          } as never
        }
        initialTab="acessos"
        roles={[]}
        connections={[]}
        grantablePermissionIds={permissions}
        permissionGroups={modules}
      />,
    ),
  );
  const tabs = document.querySelector('[role="tablist"][aria-label="Módulos de acesso"]')!;
  expect([...tabs.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)).toEqual([
    "Geral",
    "Chat",
    "Chamados",
    "Assinaturas",
  ]);
  let panel = document.querySelector('[role="tabpanel"]')!;
  expect(panel.textContent).toContain("Shared contacts");
  expect(panel.textContent).not.toContain("Chat conversation");
  await React.act(() =>
    [...tabs.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
      .find((tab) => tab.textContent === "Chat")!
      .click(),
  );
  panel = document.querySelector('[role="tabpanel"]')!;
  await React.act(() =>
    panel.querySelector<HTMLButtonElement>('[aria-label="Chat conversation"]')!.click(),
  );
  await React.act(() =>
    [...tabs.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
      .find((tab) => tab.textContent === "Geral")!
      .click(),
  );
  expect(
    document
      .querySelector('[role="tabpanel"] [aria-label="Shared contacts"]')
      ?.getAttribute("aria-checked"),
  ).toBe("true");
  await React.act(() =>
    [...document.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.trim() === "Salvar alterações")!
      .click(),
  );
  expect(api.submit).toHaveBeenCalledOnce();
  expect(new Set(api.submit.mock.calls[0][0].permissionIds)).toEqual(
    new Set(["contacts.read", "tickets.read", "conversations.read"]),
  );
});

it("mantém cadastro universal de IA em Geral sem duplicá-lo em Chat e Chamados", async () => {
  await React.act(() =>
    root.render(
      <OnboardingPerfilForm
        open
        onClose={() => {}}
        onSubmit={api.submit}
        initialTab="acessos"
        roles={[]}
        connections={[]}
        grantablePermissionIds={["ai_agents.read", "conversations.read"]}
      />,
    ),
  );
  await React.act(() => document.querySelector<HTMLButtonElement>("#access-module-chat")!.click());
  const panel = document.querySelector("#access-module-panel-chat")!;
  const headings = [...panel.querySelectorAll(":scope > div > div:first-child > p")].map(
    (heading) => heading.textContent,
  );
  expect(headings).not.toContain("Agente de IA");
  await React.act(() => document.querySelector<HTMLButtonElement>("#access-module-geral")!.click());
  expect(document.querySelector("#access-module-panel-geral")?.textContent).toContain(
    "Agente de IA",
  );
  expect(document.querySelector("#access-module-chamados")).not.toBeNull();
  await React.act(() =>
    document.querySelector<HTMLButtonElement>("#access-module-chamados")!.click(),
  );
  const ticketsPanel = document.querySelector("#access-module-panel-chamados")!;
  expect(
    [...ticketsPanel.querySelectorAll(":scope > div > div:first-child > p")].map(
      (heading) => heading.textContent,
    ),
  ).not.toContain("Agente de IA");
});
it("apresenta um único acesso geral sem conceder acesso a módulos", async () => {
  await React.act(() =>
    root.render(
      <OnboardingPerfilForm
        open
        onClose={() => {}}
        onSubmit={api.submit}
        initialTab="acessos"
        roles={[]}
        connections={[]}
        grantablePermissionIds={["settings.manage", "chat.configure", "tickets.configure"]}
      />,
    ),
  );
  const panel = document.querySelector("#access-module-panel-geral")!;
  expect(panel.querySelector('[aria-label="Configurar menu"]')).toBeNull();
  const general = panel.querySelector<HTMLButtonElement>('[aria-label="Configurações Gerais"]')!;
  expect(general.getAttribute("aria-checked")).toBe("false");
  await React.act(() => general.click());
  expect(general.getAttribute("aria-checked")).toBe("true");
});

it("unifica Geral e Chat sem abas quando a tenant libera somente Chat", async () => {
  const chatOnlyGroups = [
    {
      title: "Instâncias",
      tab: "chat",
      items: [{ id: "connections.read", label: "Ver instâncias", description: "" }],
    },
    {
      title: "Contatos",
      tab: "geral",
      items: [{ id: "contacts.read", label: "Ver contatos", description: "" }],
    },
    {
      title: "Chat",
      tab: "chat",
      items: [
        { id: "conversations.read", label: "Ver conversas", description: "" },
        { id: "history.read", label: "Ver histórico", description: "" },
      ],
    },
  ];
  await React.act(() =>
    root.render(
      <PerfilForm
        open
        onClose={() => {}}
        onSubmit={api.submit}
        initialTab="acessos"
        roles={[]}
        connections={[]}
        permissionGroups={chatOnlyGroups as never}
        unifyGeneralChat
        grantablePermissionIds={chatOnlyGroups.flatMap((group) =>
          group.items.map((item) => item.id),
        )}
      />,
    ),
  );
  expect(document.querySelector('[role="tablist"][aria-label="Módulos de acesso"]')).toBeNull();
  const panel = document.querySelector('[role="tabpanel"]')!;
  expect(
    [...panel.querySelectorAll('[role="group"]')].map((group) => group.getAttribute("aria-label")),
  ).toEqual(["Chat", "Contatos", "Instâncias"]);
  const chat = panel.querySelector<HTMLElement>('[role="group"][aria-label="Chat"]')!;
  expect(chat.textContent).toContain("Ver histórico");
});

it("bloqueia todos os acessos dependentes quando Ver está desligado", async () => {
  const groups = ["users", "roles", "departments"].map((prefix) => ({
    title: prefix,
    tab: "chat" as const,
    items: ["read", "create", "update", "delete"].map((action) => ({
      id: `${prefix}.${action}`,
      label: `${prefix}.${action}`,
      description: "",
    })),
  }));
  await React.act(() =>
    root.render(
      <PerfilForm
        open
        onClose={() => {}}
        onSubmit={api.submit}
        initialTab="acessos"
        roles={[]}
        connections={[]}
        permissionGroups={groups}
        initial={
          { id: "dependency-check", name: "Teste", active: true, permissionIds: [] } as never
        }
        grantablePermissionIds={groups.flatMap((group) => group.items.map((item) => item.id))}
      />,
    ),
  );
  for (const group of groups) {
    const control = (action: string) =>
      document.querySelector<HTMLButtonElement>(`[aria-label="${group.title}.${action}"]`)!;
    for (const action of ["create", "update", "delete"]) {
      expect(control(action).disabled).toBe(true);
      await React.act(() => control(action).click());
      expect(control(action).getAttribute("aria-checked")).toBe("false");
    }
    await React.act(() => control("read").click());
    for (const action of ["create", "update", "delete"]) {
      expect(control(action).disabled).toBe(false);
      await React.act(() => control(action).click());
      expect(control(action).getAttribute("aria-checked")).toBe("true");
    }
    await React.act(() => control("read").click());
    for (const action of ["create", "update", "delete"]) {
      expect(control(action).disabled).toBe(true);
      expect(control(action).getAttribute("aria-checked")).toBe("false");
    }
  }
});
