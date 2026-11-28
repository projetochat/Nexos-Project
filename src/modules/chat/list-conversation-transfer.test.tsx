// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { it, expect, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  transfer: vi.fn().mockResolvedValue({}),
  get: vi.fn().mockResolvedValue({
    id: "selected",
    status: "em_andamento",
    agent_id: "existing",
    department_id: "old",
  }),
  invalidate: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/trixus-api", () => ({
  conversationApi: {
    get: mocks.get,
    transferOptions: async () => ({ membershipIds: ["allowed"], departmentIds: ["new"] }),
    routing: async () => ({}),
    transferDepartment: mocks.transfer,
  },
  organizationApi: {
    listChatDepartments: async () => [
      { id: "new", name: "Financeiro" },
      { id: "hidden", name: "Oculto" },
    ],
    listUsers: async () => [],
  },
}));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (
    fn: (state: { user: { id: string; empresaId: string; permissions: string[] } }) => unknown,
  ) => fn({ user: { id: "user", empresaId: "tenant", permissions: ["conversations.assign"] } }),
}));
vi.mock("@/lib/realtime/invalidate-conversation", () => ({
  invalidateConversationQueries: mocks.invalidate,
}));
vi.mock("@/components/trixus-library", () => ({
  Modal: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{children}</button>
  ),
}));
vi.mock("./transfer-modal", () => ({
  TransferModal: ({
    departments,
    onSubmitDepartment,
  }: {
    departments: Array<{ id: string; nome: string }>;
    onSubmitDepartment: (id: string) => Promise<void>;
  }) => (
    <div>
      {departments.map((d: { id: string; nome: string }) => (
        <button key={d.id} onClick={() => onSubmitDepartment(d.id)}>
          {d.nome}
        </button>
      ))}
    </div>
  ),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { ListConversationTransfer } from "./list-conversation-transfer";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
it("opens transfer for the selected inbox row and limits options to server authorization", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const close = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await React.act(async () =>
    root.render(
      <QueryClientProvider client={qc}>
        <ListConversationTransfer conversationId="selected" onClose={close} />
      </QueryClientProvider>,
    ),
  );
  await React.act(async () => new Promise((r) => setTimeout(r, 20)));
  expect(mocks.get).toHaveBeenCalledWith("selected");
  expect(host.textContent).toContain("Financeiro");
  expect(host.textContent).not.toContain("Oculto");
  await React.act(async () => host.querySelector("button")!.click());
  expect(mocks.transfer).toHaveBeenCalledWith("selected", "new");
  expect(close).toHaveBeenCalledTimes(1);
  await React.act(async () => root.unmount());
  qc.clear();
  host.remove();
});
