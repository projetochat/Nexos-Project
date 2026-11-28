// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiMessagingConnection } from "@/lib/trixus-api";
const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  status: vi.fn(),
  remove: vi.fn(),
  removalSummary: vi.fn(),
  pendingRemoval: vi.fn(),
  startRemoval: vi.fn(),
  removalProgress: vi.fn(),
  error: vi.fn(),
}));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  createFileRoute: () => (options: unknown) => options,
}));
vi.mock("@/lib/trixus-api", async (original) => ({
  ...(await original<typeof import("@/lib/trixus-api")>()),
  connectionsApi: {
    list: mocks.list,
    status: mocks.status,
    remove: mocks.remove,
    removalSummary: mocks.removalSummary,
    pendingRemoval: mocks.pendingRemoval,
    startRemoval: mocks.startRemoval,
    removalProgress: mocks.removalProgress,
  },
  crmApi: { listContactCustomFields: async () => [] },
}));
vi.mock("@/lib/session", () => ({
  useSession: (select: (state: unknown) => unknown) =>
    select({ user: { permissions: ["connections.read", "connections.delete"] } }),
}));
vi.mock("@/lib/unified-session-runtime", async (original) => ({
  ...(await original<typeof import("@/lib/unified-session-runtime")>()),
  captureUnifiedSessionRequestGuard: () => () => {},
}));
vi.mock("sonner", () => ({ toast: { error: mocks.error, success: vi.fn() } }));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: React.PropsWithChildren) => <>{children}</>,
  PageContainer: ({ children }: React.PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("@/components/modal", () => ({
  ConfirmDialog: ({
    open,
    description,
    onConfirm,
    onClose,
  }: {
    open: boolean;
    description: React.ReactNode;
    onConfirm: () => void;
    onClose: () => void;
  }) =>
    open ? (
      <section role="alertdialog">
        {description}
        <button onClick={onClose}>Voltar</button>
        <button onClick={onConfirm}>Confirmar exclusão</button>
      </section>
    ) : null,
  Modal: ({
    open,
    title,
    children,
    footer,
  }: React.PropsWithChildren<{ open: boolean; title: string; footer: React.ReactNode }>) =>
    open ? (
      <section role="dialog" aria-label={title}>
        {children}
        {footer}
      </section>
    ) : null,
}));
import { Route } from "./chat.instancias";
let host: HTMLDivElement;
let root: Root;
let client: QueryClient;
const connection = (
  status: ApiMessagingConnection["status"],
  extra = {},
): ApiMessagingConnection => ({
  id: "isolated-instance",
  tenantId: "isolated-tenant",
  name: "Instância teste",
  providerType: "evolution",
  status,
  externalReference: "test",
  logoUrl: "data:,test",
  createdAt: "2026-10-28T00:00:00Z",
  updatedAt: "2026-10-28T00:00:00Z",
  ...extra,
});
const removeButton = () => host.querySelector<HTMLButtonElement>('button[aria-label="Remover"]')!;
const dialog = () => host.querySelector('[role="dialog"]');
async function mount(item = connection("disconnected")) {
  mocks.list.mockResolvedValue([item]);
  const Component = (Route as unknown as { component: React.ComponentType }).component;
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <Component />
      </QueryClientProvider>,
    ),
  );
  await vi.waitFor(() => expect(removeButton()).toBeTruthy());
}
async function clickRemove() {
  await act(async () => removeButton().click());
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.removalSummary.mockResolvedValue({
    counts: {
      contacts: 7,
      ongoingConversations: 3,
      closedConversations: 2,
      tasks: 0,
      campaigns: 0,
      accessProfiles: 1,
      groups: 1,
      botFlows: 0,
    },
  });
  mocks.pendingRemoval.mockResolvedValue(null);
  mocks.startRemoval.mockResolvedValue({ id: "operation-a" });
  mocks.removalProgress.mockResolvedValue({
    status: "running",
    percent: 65,
    phase: "Conferindo vínculos",
    error: null,
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("NETWORK_BLOCKED");
    }),
  );
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  host.remove();
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
describe("Remoção de instância: resumo e confirmação com APIs isoladas", () => {
  it.each(["connected", "connecting", "error", "disconnected"] as const)(
    "abre resumo no estado %s sem remoção antecipada ou bloqueio por status",
    async (status) => {
      await mount(connection(status));
      await clickRemove();
      await vi.waitFor(() => expect(dialog()?.textContent).toContain("Histórico de Registros"));
      expect(mocks.removalSummary).toHaveBeenCalledExactlyOnceWith("isolated-instance");
      expect(mocks.status).not.toHaveBeenCalled();
      expect(mocks.remove).not.toHaveBeenCalled();
      expect(mocks.startRemoval).not.toHaveBeenCalled();
    },
  );
  it("exige confirmação explícita e acompanha a operação sem DELETE legado", async () => {
    await mount(connection("connected"));
    await clickRemove();
    await vi.waitFor(() => expect(dialog()?.textContent).toContain("Histórico de Registros"));
    const exclude = [...host.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent === "Excluir instância",
    )!;
    expect(exclude.disabled).toBe(false);
    await act(async () => exclude.click());
    expect(host.querySelector('[role="alertdialog"]')?.textContent).toContain("irreversível");
    expect(mocks.startRemoval).not.toHaveBeenCalled();
    await act(async () =>
      [...host.querySelectorAll<HTMLButtonElement>("button")]
        .find((b) => b.textContent === "Confirmar exclusão")!
        .click(),
    );
    await vi.waitFor(() =>
      expect(mocks.startRemoval).toHaveBeenCalledExactlyOnceWith(
        "isolated-instance",
        expect.any(String),
        undefined,
      ),
    );
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(host.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("65");
    expect(host.textContent).toContain("65 de 100%");
  });
  it("falha fechada se o resumo não puder ser carregado", async () => {
    mocks.removalSummary.mockRejectedValue(new Error("Resumo indisponível"));
    await mount();
    await clickRemove();
    await vi.waitFor(() => expect(host.textContent).toContain("Resumo indisponível"));
    const exclude = [...host.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent === "Excluir instância",
    )!;
    expect(exclude.disabled).toBe(true);
    expect(mocks.startRemoval).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("desabilita confirmação enquanto aguarda resumo sem executar operação", async () => {
    let resolve!: (value: { counts: Record<string, number> }) => void;
    mocks.removalSummary.mockReturnValue(
      new Promise<{ counts: Record<string, number> }>((done) => {
        resolve = done;
      }),
    );
    await mount();
    await clickRemove();
    expect(dialog()).toBeTruthy();
    const exclude = [...host.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent === "Excluir instância",
    )!;
    expect(exclude.disabled).toBe(true);
    expect(mocks.startRemoval).not.toHaveBeenCalled();
    await act(async () => resolve({ counts: { contacts: 0 } }));
    expect(exclude.disabled).toBe(false);
    expect(mocks.startRemoval).not.toHaveBeenCalled();
  });
  it("retoma operação pendente sem repetir a solicitação de remoção", async () => {
    mocks.pendingRemoval.mockResolvedValue({ id: "pending-operation" });
    await mount(connection("error", { serviceEnabled: false }));
    await clickRemove();
    await vi.waitFor(() => expect(mocks.removalProgress).toHaveBeenCalledWith("pending-operation"));
    expect(mocks.status).not.toHaveBeenCalled();
    expect(mocks.startRemoval).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });
});
