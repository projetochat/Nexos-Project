// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  locate: undefined as string | undefined,
  filters: {
    search: true,
    instances: true,
    customers: true,
    private: true,
    groups: true,
    unread: true,
  } as import("@/lib/chat-filter-configuration").ChatFilters,
  catalog: [] as import("@/lib/chat-filter-configuration").ChatContactFilterField[],
  navigate: vi.fn(),
  list: vi.fn(async (options: Record<string, unknown>) => {
    expect(options).toBeDefined();
    return { items: [], counts: { ativas: 0, standby: 0, fila: 0, leads: 0 } };
  }),
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  lazyRouteComponent: () => () => null,
  useParams: () => ({ conversationId: "target" }),
  useRouterState: ({ select }: { select: (s: { location: { pathname: string } }) => unknown }) =>
    select({ location: { pathname: "/chat/target" } }),
  useSearch: () => ({ locate: state.locate }),
  useNavigate: () => state.navigate,
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock("@/components/app-shell", () => ({
  AppShellFull: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("./contatos", () => ({ ContactFormModal: () => null, contactPayload: vi.fn() }));
vi.mock("@/modules/chat/groups", () => ({ CreateGroupModal: () => null }));
vi.mock("@/components/active-conversation-orchestrator", () => ({
  ActiveConversationOrchestrator: () => null,
}));
vi.mock("@/components/bulk-conversation-action-modal", () => ({
  BulkConversationActionModal: () => null,
}));
vi.mock("@/components/disconnected-instance-alerts", () => ({
  DisconnectedInstanceAlerts: () => null,
}));
vi.mock("@/lib/trixus-api", () => ({
  conversationApi: { list: state.list },
  crmApi: {
    listCustomers: async () => ({
      items: [{ id: "customer-filter", nome: "Cliente sintético", cor: "#123456" }],
    }),
  },
  groupsApi: {},
}));
vi.mock("@/lib/unified-session-runtime", async (original) => {
  const actual = await original<typeof import("@/lib/unified-session-runtime")>();
  return {
    ...actual,
    moduleSessionQueryKey: () => ["trixus-module", "chat", "fixture-user", "fixture-tenant", 0],
  };
});
vi.mock("@/lib/session", () => ({
  useSession: (select: (s: unknown) => unknown) =>
    select({ user: { id: "synthetic", empresaId: "tenant", permissions: [] } }),
}));
vi.mock("@/lib/queue-prefs", () => ({
  useQueuePrefs: () => [
    { id: "ativas", label: "Ativas", enabled: true },
    { id: "standby", label: "Standby", enabled: true },
    { id: "fila", label: "Fila", enabled: true },
    { id: "leads", label: "Leads", enabled: true },
  ],
}));
vi.mock("@/hooks/use-chat-filter-configuration", () => ({
  useChatContactFilterCatalog: () => ({ data: state.catalog, isError: false }),
  useChatFilterConfiguration: () => ({
    data: { revision: 1, configuration: state.filters },
    isError: false,
  }),
}));
vi.mock("@/lib/perms", () => ({ useChatPerms: () => ({ visualiza_leads: true }) }));
vi.mock("@/lib/realtime/hooks", () => ({ useRealtimeInbox: () => ({ status: "connected" }) }));
vi.mock("@/lib/use-connected-messaging-connections", () => ({
  useConnectedMessagingConnections: () => ({
    allConnections: [
      {
        id: "connection-filter",
        name: "Instância sintética",
        externalReference: "instance-filter",
      },
    ],
  }),
}));
import { InboxLayout } from "./chat.index";
import { getInboxTab, setInboxTab } from "@/lib/inbox-tab-state";

it("preserves visible filters, clears hidden filters and consumes dashboard locate markers", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw Error("NETWORK_BLOCKED");
    }),
  );
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  const render = () =>
    React.act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <InboxLayout>
            <div>Conversation</div>
          </InboxLayout>
        </QueryClientProvider>,
      );
      await new Promise((r) => setTimeout(r, 0));
    });
  try {
    setInboxTab("ativas");
    await render();
    expect(
      [...host.querySelectorAll("button")].some(
        (button) => button.textContent === "Humano" || button.textContent === "Agente IA",
      ),
    ).toBe(false);
    state.filters.contactFields = ["contactProfile"];
    state.catalog = [
      {
        id: "contactProfile",
        label: "Perfil do Contato",
        available: true,
        options: [{ value: "profile-a", label: "Gestor" }],
      },
    ];
    await render();
    await React.act(async () =>
      host
        .querySelector<HTMLInputElement>('[role=combobox][aria-label="Perfil do Contato"]')!
        .click(),
    );
    await React.act(async () =>
      [...document.querySelectorAll<HTMLButtonElement>("[role=option]")]
        .find((button) => button.textContent === "Gestor")!
        .click(),
    );
    await React.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(state.list.mock.calls.at(-1)?.[0]).toHaveProperty(
      "contactFilters",
      JSON.stringify({ contactProfile: "profile-a" }),
    );
    state.filters.contactFields = [];
    await render();
    await React.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.querySelector('[aria-label="Perfil do Contato"]')).toBeNull();
    const activeInboxFilters = () => {
      const active = client
        .getQueryCache()
        .findAll({ queryKey: ["trixus", "conversations"], type: "active" })
        .filter((query) => {
          const key = query.queryKey.at(-1);
          return key && typeof key === "object" && "tab" in key;
        });
      expect(active).toHaveLength(1);
      return active[0].queryKey.at(-1);
    };
    expect(activeInboxFilters()).toMatchObject({ contactFilters: undefined });
    let input = host.querySelector<HTMLInputElement>('input[placeholder="Buscar conversas..."]')!;
    await React.act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        input,
        "filtro anterior",
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await React.act(async () =>
      [...host.querySelectorAll("button")].find((b) => b.textContent === "Privado")!.click(),
    );
    await React.act(async () =>
      host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click(),
    );
    for (const [label, option] of [
      ["Instância", "Instância sintética"],
      ["Cliente do Contato", "Cliente sintético"],
    ]) {
      const filter = [...host.querySelectorAll("p")].find(
        (p) => p.textContent === label,
      )!.parentElement!;
      await React.act(async () => filter.querySelector("button")!.click());
      await React.act(async () =>
        [...filter.querySelectorAll("button")]
          .find((button) => button.textContent?.trim() === option)!
          .click(),
      );
      // A multiselect stays open for additional choices; close it before using the next field.
      await React.act(async () => filter.querySelector("button")!.click());
    }
    expect(state.list.mock.calls.at(-1)![0]).toMatchObject({
      source: "privado",
      onlyUnread: true,
      q: "filtro anterior",
      customerId: "customer-filter",
      instance: "instance-filter",
    });
    await render();
    expect(input.value).toBe("filtro anterior");
    expect(state.navigate).not.toHaveBeenCalled();
    state.filters = {
      search: false,
      instances: false,
      customers: false,
      private: false,
      groups: false,
      unread: false,
    };
    await render();
    // Returning to a fresh cached filter key need not issue another request.
    expect(activeInboxFilters()).toMatchObject({
      source: "privado",
      onlyUnread: true,
      query: "filtro anterior",
      selectedCliente: undefined,
      selectedInstancia: undefined,
    });
    expect(host.querySelector('input[placeholder="Buscar conversas..."]')).not.toBeNull();
    expect(
      [...host.querySelectorAll("button")].some(
        (button) => button.textContent === "Privado" || button.textContent === "Grupos",
      ),
    ).toBe(true);
    state.filters = {
      search: true,
      instances: true,
      customers: true,
      private: true,
      groups: true,
      unread: true,
    };
    await render();
    input = host.querySelector<HTMLInputElement>('input[placeholder="Buscar conversas..."]')!;
    expect(input.value).toBe("filtro anterior");
    // Returning to a fresh cached filter key need not issue another request.
    expect(activeInboxFilters()).toMatchObject({
      source: "privado",
      onlyUnread: true,
      query: "filtro anterior",
      selectedCliente: undefined,
      selectedInstancia: undefined,
    });
    state.locate = "standby";
    await render();
    expect(input.value).toBe("");
    expect(getInboxTab()).toBe("standby");
    expect(state.list.mock.calls.at(-1)![0]).toMatchObject({
      tab: "standby",
      source: "todos",
      onlyUnread: false,
      q: "",
      customerId: undefined,
      instance: undefined,
    });
    expect(state.navigate).toHaveBeenCalledOnce();
    const navigation = state.navigate.mock.calls[0][0];
    expect(navigation).toMatchObject({
      to: "/chat/$conversationId",
      params: { conversationId: "target" },
      replace: true,
    });
    expect(navigation.search({ locate: "standby", tab: "leads" })).toEqual({
      locate: undefined,
      tab: "leads",
    });
    state.list.mockRejectedValue(Object.assign(Error("FILTER_UNAVAILABLE"), { status: 400 }));
    await React.act(async () => {
      await client.invalidateQueries({ queryKey: ["trixus", "conversations"] });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.querySelector("[role=alert]")?.textContent).toContain(
      "Não foi possível carregar as conversas",
    );
    expect(host.textContent).not.toContain("Nenhuma conversa neste filtro.");
    expect(
      [...host.querySelectorAll("button")].some(
        (button) => button.textContent === "Recarregar filtros",
      ),
    ).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    await React.act(async () => root.unmount());
    client.clear();
    host.remove();
    vi.unstubAllGlobals();
    state.locate = undefined;
  }
});
