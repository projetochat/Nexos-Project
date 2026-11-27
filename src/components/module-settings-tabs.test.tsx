import { cleanSettingsTabUrl, selectedSettingsTab } from "@/lib/settings-tab-navigation";
// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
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
  modules: { chat: true, tickets: true, telemetry: true, subscriptions: true },
  mounts: [] as string[],
}));
vi.mock("@/lib/unified-session-runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/unified-session-runtime")>()),
  usePresentedSession: (selector: TestSessionSelector) =>
    selector({
      user: { id: "u", empresaId: "t", roleKey: "tenant_admin", permissions: state.permissions },
    }),
}));
vi.mock("@/hooks/use-tenant-entitlements", () => ({
  useTenantEntitlements: () => ({
    data: { features: state.modules },
    isPending: false,
    isError: false,
  }),
  tenantModules: <T,>(features: T) => features,
}));
vi.mock("./app-shell", () => ({
  AppShell: ({ children }: React.PropsWithChildren) => <div data-testid="shell">{children}</div>,
  PageContainer: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("./settings-hub", () => ({ SettingsBackLink: () => null }));
vi.mock("./chat-filter-settings", () => ({
  ChatFilterSettingsPage: () => {
    state.mounts.push("chat-filters");
    return <p>Conteúdo filtros</p>;
  },
}));
vi.mock("@/routes/configuracoes.geral", () => ({
  GeralPage: () => {
    state.mounts.push("queues");
    return <p>Conteúdo filas</p>;
  },
}));
vi.mock("@/routes/configuracoes.integracoes", () => ({
  IntegracoesSettings: () => {
    state.mounts.push("channels");
    return <p>Conteúdo canais</p>;
  },
}));
vi.mock("@/routes/configuracoes.variaveis", () => ({
  VariablesSettingsPage: () => {
    state.mounts.push("variables");
    return <p>Conteúdo variáveis</p>;
  },
}));
vi.mock("@/routes/configuracoes.controle-numeracao", () => ({
  ControleNumeracaoPage: ({ module }: { module: string }) => {
    state.mounts.push(module === "CHAT" ? "chat-numbering" : "ticket-numbering");
    return <p>Conteúdo numeração {module}</p>;
  },
}));
vi.mock("@/modules/telemetry/resources", () => ({
  TelemetryResources: ({ kind, embedded }: { kind: string; embedded: boolean }) => {
    expect(embedded).toBe(true);
    state.mounts.push(kind === "rules" ? "telemetry-events" : "telemetry-integrations");
    return <p>Conteúdo telemetria {kind}</p>;
  },
}));
vi.mock("@/routes/admin.configuracoes", () => ({
  PlatformSettingsContent: () => {
    state.mounts.push("platform");
    return <p>Conteúdo plataforma</p>;
  },
}));
vi.mock("@/routes/admin.licencas", () => ({
  LicencasSettingsContent: () => {
    state.mounts.push("licencas");
    return <p>Conteúdo licenças</p>;
  },
}));
vi.mock("@/routes/admin.monitoramento", () => ({
  MonitoramentoSettingsContent: () => {
    state.mounts.push("monitoramento");
    return <p>Conteúdo monitoramento</p>;
  },
}));
vi.mock("@/routes/admin.logs", () => ({
  LogsSettingsContent: () => {
    state.mounts.push("log");
    return <p>Conteúdo log</p>;
  },
}));
vi.mock("@/routes/admin.auditoria", () => ({
  AuditoriaSettingsContent: () => {
    state.mounts.push("auditoria");
    return <p>Conteúdo auditoria</p>;
  },
}));
import { ModuleSettingsTabs } from "./module-settings-tabs";
import { settingsDestination } from "@/lib/settings-route-context";
import { settingsGroups } from "@/lib/settings-catalog";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
const allPermissions = [...state.permissions];
beforeEach(() => {
  state.permissions = [...allPermissions];
  state.modules = { chat: true, tickets: true, telemetry: true, subscriptions: true };
  state.mounts = [];
});
afterEach(async () => {
  if (root) await React.act(async () => root.unmount());
  host?.remove();
});
async function render(
  module: "chat" | "tickets" | "telemetry" | "subscriptions",
  active?: string,
  standalone = false,
) {
  const entries = settingsGroups(
    { roleKey: "tenant_admin", permissions: allPermissions },
    { chat: true, tickets: true, telemetry: true, subscriptions: true },
  ).find((group) => group.id === module)!.entries;
  const parent = createRootRoute();
  const routes = [
    createRoute({
      getParentRoute: () => parent,
      path: settingsDestination(module, entries[0].id).to,
      beforeLoad: ({ location }) => cleanSettingsTabUrl(module, location),
      validateSearch: (s: Record<string, unknown>) => ({ tab: s.tab }),
      component: () => (
        <ModuleSettingsTabs
          module={module}
          active={active ?? entries[0].id}
          standalone={standalone}
        />
      ),
    }),
  ];
  const router = createRouter({
    history: createMemoryHistory({
      initialEntries: [
        settingsDestination(module, active ?? entries[0].id).to +
          "?tab=" +
          (active ?? entries[0].id),
      ],
    }),
    routeTree: parent.addChildren(routes),
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await React.act(async () => {
    await router.load();
    root.render(<RouterProvider router={router} />);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  return { router, entries };
}
it.each(["chat", "tickets", "telemetry", "subscriptions"] as const)(
  "navigates every %s tab with the real router and a single content panel",
  async (module) => {
    const { router, entries } = await render(module, undefined, true);
    for (const entry of entries) {
      const tab = host.querySelector<HTMLAnchorElement>(`#module-tab-${module}-${entry.id}`)!;
      expect(tab).toBeTruthy();
      await React.act(async () => {
        tab.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(router.state.location.pathname).toBe(settingsDestination(module, entry.id).to);
      expect(router.state.location.searchStr).toBe("");
      expect(selectedSettingsTab(router.state.location)).toBe(entry.id);
      expect(tab.getAttribute("href")).toBe(settingsDestination(module, entry.id).to);
      expect(host.querySelectorAll("[role=tabpanel]")).toHaveLength(1);
      expect(host.querySelectorAll("[data-testid=shell]")).toHaveLength(1);
      expect(host.querySelector("[role=tab][aria-selected=true]")?.textContent).toBe(
        module === "telemetry"
          ? entry.id === "telemetry-integrations"
            ? "Integrações"
            : "Eventos"
          : entry.title,
      );
      expect(state.mounts).toContain(entry.id);
    }
  },
);
it("requires the shared Subscriptions configuration grant even for Audit", async () => {
  state.permissions = ["central.access", "platform.audit.read"];
  await render("subscriptions", "auditoria");
  expect(host.textContent).toContain("não possui acesso");
  expect(host.querySelectorAll("[role=tab]")).toHaveLength(0);
  expect(state.mounts).not.toContain("auditoria");
  expect(state.mounts).not.toContain("platform");
});
it("does not mount an unauthorized active context", async () => {
  state.permissions = ["central.access", "platform.audit.read"];
  await render("subscriptions", "platform");
  expect(host.textContent).toContain("não possui acesso");
  expect(state.mounts).not.toContain("platform");
});
it("does not mount any context for an unlicensed module", async () => {
  state.modules.chat = false;
  await render("chat");
  expect(host.textContent).toContain("não está liberado");
  expect(state.mounts).toEqual([]);
});

it("hides Chat integrations and refuses direct content for a client tenant even with Chat configuration access", async () => {
  state.permissions = ["chat.configure", "settings.manage", "contacts.read"];
  await render("chat", "channels");
  expect(
    [...host.querySelectorAll("[role=tab]")].some(
      (tab) => tab.textContent === "Integrações do Chat",
    ),
  ).toBe(false);
  expect(host.textContent).toContain("não possui acesso");
  expect(state.mounts).not.toContain("channels");
});

it("orders Chat tabs as numbering, filters and queues for a client", async () => {
  state.permissions = ["chat.configure", "contacts.read"];
  await render("chat");
  expect([...host.querySelectorAll("[role=tab]")].map((tab) => tab.textContent)).toEqual([
    "Parâmetros Gerais",
    "Numeração do Chat",
    "Filtros do Chat",
    "Clientes em Espera",
    "Filas do Chat",
    "Notificações",
  ]);
});

vi.mock("./module-settings-restore", () => ({ ModuleSettingsRestore: () => null }));

vi.mock("./chat-waiting-settings", () => ({
  ChatWaitingSettingsPage: () => {
    state.mounts.push("waiting");
    return <p>Clientes em Espera</p>;
  },
}));

vi.mock("./chat-parameters-settings", () => ({
  ChatParametersSettingsPage: () => {
    state.mounts.push("chat-parameters");
    return <p>Parâmetros Gerais</p>;
  },
}));
vi.mock("./task-management/notification-settings-page", () => ({
  NotificationSettingsPage: () => {
    state.mounts.push("notifications");
    return <p>Notificações</p>;
  },
}));

// Session-hook mock accepts only the public identity fields exercised by this fixture.
type TestSessionSelector = (snapshot: {
  user: {
    id?: string;
    empresaId?: string;
    roleKey?: string;
    permissions?: string[];
    [key: string]: unknown;
  } | null;
  hydrated?: boolean;
}) => unknown;
