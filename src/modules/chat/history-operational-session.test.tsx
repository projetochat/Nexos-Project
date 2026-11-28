// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ history: vi.fn(), messages: vi.fn(), phoneAllowed: true }));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/components/app-shell", () => ({
  AppShellFull: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("@/components/dashboard-filters", () => ({ DashboardFiltersBar: () => null }));
vi.mock("@/components/active-conversation-orchestrator", () => ({
  ActiveConversationOrchestrator: () => null,
}));
vi.mock("@/lib/realtime/client", () => ({ onRealtimeEvent: () => () => {} }));
vi.mock("@/lib/trixus-api", () => ({
  operationsApi: { history: api.history },
  messageApi: { list: api.messages },
  conversationApi: {},
}));
vi.mock("@/modules/chat/conversation", () => ({
  ContactPanel: () => null,
  useConversationDocuments: () => ({ printConversation: () => {}, exportConversation: () => {} }),
  MessageBubble: () => null,
}));
import { HistoricoPage } from "./history";
import { useSession } from "@/lib/session";
import { configureUnifiedSessionTransport } from "@/lib/unified-session-transport";
import {
  clearUnifiedSessionRuntime,
  openUnifiedOperationalContext,
} from "@/lib/unified-session-runtime";
let root: Root;
let host: HTMLDivElement;
let client: QueryClient;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Network disabled in isolated history phone render");
    }),
  );
  vi.stubEnv("VITE_TRIXUS_UNIFIED_ADMIN_ENABLED", "true");
  clearUnifiedSessionRuntime();
  api.phoneAllowed = true;
  api.history.mockReset();
  api.messages.mockReset().mockResolvedValue({ items: [], nextCursor: null });
  localStorage.clear();
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await React.act(async () => root.unmount());
  client.clear();
  host.remove();
  localStorage.clear();
  clearUnifiedSessionRuntime();
  useSession.setState({ user: null });
  vi.unstubAllEnvs();
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
async function renderPhone(phone: string) {
  const contact = {
    id: "synthetic-contact",
    nome: "Contato sintético",
    telefone: phone,
    avatar_url: null,
  };
  api.history.mockResolvedValue({
    items: [
      {
        id: "synthetic-phone-history",
        status: "fechada",
        is_group: false,
        protocolo: "000002",
        created_at: "2026-10-27T12:00:00Z",
        closed_at: "2026-10-27T13:00:00Z",
        last_message_at: "2026-10-27T13:00:00Z",
        connection: { name: "Synthetic instance", color: "#7c3aed" },
        department: { nome: "Atendimento" },
        contact,
      },
    ],
    total: 1,
    page: 1,
    totalPages: 1,
  });
  await React.act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <HistoricoPage />
      </QueryClientProvider>,
    ),
  );
  await React.act(async () => {
    await settle();
    await settle();
  });
  expect(contact.telefone).toBe(phone);
}
it.each([true, false])(
  "uses operational permissions and tenant in history (allowed: %s)",
  async (allowed) => {
    const granted = ["history.read", "chat.phone.read", "messages.send"];
    useSession.setState({
      hydrated: true,
      impersonating: null,
      user: {
        id: "central-user",
        nome: "Central",
        email: "central@example.invalid",
        role: "super_admin",
        empresaId: "platform",
        permissions: allowed ? [] : granted,
      },
    });
    const operational = {
      accessToken: "synthetic-operational-access",
      refreshToken: "synthetic-refresh",
      user: {
        id: "central-user",
        name: "Operador Root",
        email: "central@example.invalid",
        roleKey: "agent",
        roleId: "root-role",
        platformRole: "ADMIN",
      },
      tenant: { id: "root-id", name: "Root", slug: "root" },
      membership: { id: "root-membership", role: "agent", roleId: "root-role" },
      permissions: allowed ? granted : ["history.read"],
    };
    configureUnifiedSessionTransport({
      centralRequest: async <T,>() => structuredClone(operational) as T,
      apiBaseUrl: () => "http://synthetic.invalid/api",
      fetch,
      logoutPlatform: async () => {},
    });
    localStorage.setItem(
      "trixus.history.filters.central-user",
      JSON.stringify({ search: "previous-tenant-private-filter", filters: { period: "today" } }),
    );
    await openUnifiedOperationalContext();
    await renderPhone("551191234567");
    expect(host.textContent?.includes("(11) 99123-4567")).toBe(allowed);
    expect(api.history.mock.calls.at(-1)?.[0]?.q).toBeUndefined();
    expect(
      localStorage.getItem("trixus.history.filters.root-id.internal.central-user"),
    ).not.toContain("previous-tenant-private-filter");
    const button = host.querySelector<HTMLButtonElement>('[aria-label="Nova conversa"]')!;
    expect(button.disabled).toBe(!allowed);
    const query = client
      .getQueryCache()
      .getAll()
      .find((q) => q.queryKey[0] === "operations");
    expect(query?.queryKey[2]).toBe("root-id:central-user:basic-contact");
  },
);

vi.mock("@/hooks/use-chat-filter-configuration", () => ({
  useChatFilterConfiguration: () => ({
    data: {
      configuration: {
        search: true,
        instances: true,
        customers: true,
        private: true,
        groups: true,
        unread: true,
      },
    },
    refetch: vi.fn(),
  }),
  useChatContactFilterCatalog: () => ({ data: [], refetch: vi.fn() }),
}));
