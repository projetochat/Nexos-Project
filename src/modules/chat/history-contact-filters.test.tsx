// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  history: vi.fn(),
  configuration: {
    search: true,
    instances: true,
    customers: true,
    private: true,
    groups: true,
    unread: true,
    contactFields: ["tags", "contactProfile", "additional:11111111-1111-4111-8111-111111111111"],
  },
  catalog: [
    {
      id: "tags",
      label: "Etiquetas",
      available: true,
      options: [{ value: "tag-a", label: "VIP" }],
    },
    {
      id: "contactProfile",
      label: "Perfil do Contato",
      available: true,
      options: [{ value: "profile-a", label: "Gestor" }],
    },
    {
      id: "additional:11111111-1111-4111-8111-111111111111",
      label: "Região (adicional)",
      available: true,
      options: [{ value: "Sul", label: "Sul" }],
    },
  ],
}));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/components/app-shell", () => ({
  AppShellFull: ({ children }: import("react").PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("@/components/dashboard-filters", () => ({
  DashboardFiltersBar: ({
    extraFilters,
    onClear,
  }: import("react").ComponentProps<
    typeof import("@/components/dashboard-filters").DashboardFiltersBar
  >) => (
    <section>
      {extraFilters}
      <button onClick={onClear}>Limpar filtros</button>
    </section>
  ),
}));
vi.mock("@/components/active-conversation-orchestrator", () => ({
  ActiveConversationOrchestrator: () => null,
}));
vi.mock("@/lib/realtime/client", () => ({ onRealtimeEvent: () => () => {} }));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (select: TestSessionSelector) =>
    select({
      user: {
        id: "user-a",
        empresaId: "tenant-a",
        permissions: ["history.read", "contacts.additional_fields.read"],
      },
    }),
}));
vi.mock("@/hooks/use-chat-filter-configuration", () => ({
  useChatFilterConfiguration: () => ({
    data: { configuration: state.configuration },
    refetch: vi.fn(),
  }),
  useChatContactFilterCatalog: () => ({ data: state.catalog, refetch: vi.fn() }),
}));
vi.mock("@/lib/trixus-api", () => ({
  operationsApi: { history: state.history },
  messageApi: { list: vi.fn() },
  conversationApi: {},
}));
vi.mock("./conversation", () => ({
  ContactPanel: () => null,
  useConversationDocuments: () => ({ printConversation: () => {}, exportConversation: () => {} }),
  MessageBubble: () => null,
}));
import { HistoricoPage } from "./history";
it("applies the shared native/additional selection to History server queries and clears it without saving configuration", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw Error("NETWORK_DISABLED");
    }),
  );
  state.history.mockResolvedValue({ items: [], total: 0, page: 1, totalPages: 1 });
  localStorage.clear();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const settle = () =>
    React.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  try {
    await React.act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <HistoricoPage />
        </QueryClientProvider>,
      ),
    );
    await settle();
    expect(host.querySelector('[role=combobox][aria-label="Etiquetas"]')).toBeNull();
    const choose = async (label: string, value: string) => {
      await React.act(async () =>
        host.querySelector<HTMLInputElement>(`[role=combobox][aria-label="${label}"]`)!.click(),
      );
      await React.act(async () =>
        [...document.querySelectorAll<HTMLButtonElement>("[role=option]")]
          .find((button) => button.textContent === value)!
          .click(),
      );
      await settle();
    };
    await choose("Perfil do contato", "Gestor");
    await choose("Região", "Sul");
    expect(JSON.parse(state.history.mock.calls.at(-1)![0].contactFilters)).toEqual({
      contactProfile: "profile-a",
      "additional:11111111-1111-4111-8111-111111111111": "Sul",
    });
    expect(state.history.mock.calls.at(-1)![0]).toMatchObject({
      status: "fechada",
      page: 1,
      pageSize: 20,
    });
    await React.act(async () =>
      [...host.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent === "Limpar filtros")!
        .click(),
    );
    await settle();
    expect(state.history.mock.calls.at(-1)![0].contactFilters).toBeUndefined();
    expect(state.configuration.contactFields).toHaveLength(3);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    await React.act(async () => root.unmount());
    client.clear();
    host.remove();
    localStorage.clear();
    vi.unstubAllGlobals();
  }
});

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
