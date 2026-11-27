// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  user: {
    id: "user-a",
    empresaId: "tenant-a",
    portalAccessId: "portal-a",
    permissions: ["tickets.create", "tickets.read", "conversations.read"],
  },
  context: vi.fn(),
  create: vi.fn(),
  createCommandResult: vi.fn().mockResolvedValue({ status: "pending" }),
  conversations: vi.fn(),
  saved: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (selector: (value: unknown) => unknown) => selector({ user: state.user }),
  onUnifiedSessionContextBoundary: () => () => {},
  moduleSessionQueryKey: () => [
    "tickets",
    state.user.id,
    state.user.empresaId,
    state.user.portalAccessId,
    0,
  ],
}));
vi.mock("@/hooks/use-tenant-entitlements", () => ({
  useTenantEntitlements: () => ({ data: { features: { chat: false, tickets: true } } }),
}));
vi.mock("@/lib/realtime/client", () => ({ onRealtimeEvent: () => () => {} }));
vi.mock("@/components/ticket-rich-text-editor", () => ({
  RichTextEditor: ({ value, onChange }: { value: string; onChange: (value: string) => void }) => (
    <textarea aria-label="Descrição" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
vi.mock("@/lib/trixus-api", () => ({
  ticketApi: {
    portalCreateContext: state.context,
    create: state.create,
    createCommandResult: state.createCommandResult,
  },
  organizationApi: {
    listDepartments: async () => [{ id: "service", name: "Atendimento" }],
    listUsers: async () => [],
  },
  crmApi: { listCustomers: async () => ({ items: [] }), listContacts: async () => ({ items: [] }) },
  conversationApi: { list: state.conversations },
  aiApi: {},
  messageApi: {},
}));
import { TicketEditor } from "./page";
let dispose: (() => Promise<void>) | undefined;
afterEach(async () => {
  await dispose?.();
  dispose = undefined;
  vi.clearAllMocks();
  state.user.portalAccessId = "portal-a";
  sessionStorage.clear();
});
async function view(portal = true) {
  Object.defineProperty(globalThis, "crypto", { configurable: true, value: webcrypto });
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const query = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const render = () =>
    React.act(async () =>
      root.render(
        <QueryClientProvider client={query}>
          <TicketEditor open onClose={() => {}} onSaved={state.saved} customerPortal={portal} />
        </QueryClientProvider>,
      ),
    );
  const settle = () =>
    React.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  await render();
  await settle();
  dispose = async () => {
    await React.act(async () => root.unmount());
    query.clear();
    host.remove();
  };
  return { query, render, settle };
}
function context(full = true) {
  return {
    customer: { id: "customer-a", name: "Cliente" },
    contact: { id: "contact-a", name: "Contato" },
    branch: { id: "branch-a", name: "Matriz" },
    department: full ? null : { id: "dept-a", name: "Comercial" },
    serviceDepartment: full ? null : { id: "service", name: "Atendimento" },
    ...(full
      ? {
          accessProfile: "FULL_ACCESS",
          departments: [
            { id: "dept-a", name: "Comercial" },
            { id: "dept-b", name: "Financeiro" },
          ],
        }
      : {}),
  };
}
function department() {
  return [...document.querySelectorAll("label")].find((label) =>
    label.textContent?.startsWith("Departamento *"),
  )!;
}
async function change(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
) {
  await React.act(async () => {
    const proto =
      element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : element instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(element, value);
    element.dispatchEvent(
      new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }),
    );
  });
}
describe("tickets domain forms", () => {
  it("lets Full choose an active department and preserves that choice through refetch", async () => {
    state.context.mockResolvedValue(context());
    const { query, settle } = await view();
    const select = department().querySelector("select")!;
    expect([...select.options].map((option) => option.value)).toEqual(["", "dept-a", "dept-b"]);
    await change(select, "dept-b");
    await React.act(async () => {
      await query.refetchQueries({ queryKey: ["tickets", "portal-create-context"] });
    });
    await settle();
    expect(department().querySelector("select")!.value).toBe("dept-b");
    expect(state.conversations).not.toHaveBeenCalled();
  });
  it("keeps the assigned department read-only for Manager/Collaborator", async () => {
    state.context.mockResolvedValue(context(false));
    await view();
    expect(department().querySelector("select")).toBeNull();
    const input = department().querySelector("input")!;
    expect(input.readOnly).toBe(true);
    expect(input.value).toBe("Comercial");
  });
  it("keeps a creation key after a lost response and resets local form state on binding change", async () => {
    state.context.mockResolvedValue(context());
    state.create
      .mockRejectedValueOnce(new Error("Resposta perdida"))
      .mockResolvedValue({ id: "ticket-a", protocol: "000001" });
    const { render, settle } = await view();
    await change(department().querySelector("select")!, "dept-b");
    const title = [...document.querySelectorAll("label")]
      .find((label) => label.textContent?.startsWith("Título *"))!
      .querySelector("input")!;
    await change(title, "Chamado de teste");
    await change(document.querySelector("textarea")!, "Descrição de teste");
    const save = () =>
      React.act(async () =>
        [...document.querySelectorAll("button")]
          .find((button) => button.textContent === "Salvar")!
          .click(),
      );
    await save();
    await settle();
    await save();
    await settle();
    expect(state.create).toHaveBeenCalledTimes(2);
    const [first, second] = state.create.mock.calls.map(([input]) => input);
    expect(first.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
    expect(first.customerDepartmentId).toBe("dept-b");
    expect(state.saved).toHaveBeenCalledTimes(1);
    state.user.portalAccessId = "portal-b";
    await render();
    await settle();
    expect(
      [...document.querySelectorAll("label")]
        .find((label) => label.textContent?.startsWith("Título *"))!
        .querySelector("input")!.value,
    ).toBe("");
  });
  it("recovers a committed creation after closing/reopening without a second POST or attaching a changed draft", async () => {
    state.context.mockResolvedValue(context());
    state.create.mockRejectedValueOnce(new Error("Lost response after commit"));
    state.createCommandResult.mockResolvedValueOnce({
      status: "committed",
      ticket: { id: "persisted-ticket", protocol: "000002" },
    });
    async function fill(titleText: string) {
      await change(department().querySelector("select")!, "dept-b");
      await change(
        [...document.querySelectorAll("label")]
          .find((label) => label.textContent?.startsWith("Título *"))!
          .querySelector("input")!,
        titleText,
      );
      await change(document.querySelector("textarea")!, "Descrição de teste");
    }
    async function save() {
      await React.act(async () =>
        [...document.querySelectorAll("button")]
          .find((button) => button.textContent === "Salvar")!
          .click(),
      );
    }
    const first = await view();
    await fill("First intent");
    await save();
    await first.settle();
    expect(state.create).toHaveBeenCalledTimes(1);
    const commandKey = state.create.mock.calls[0][0].idempotencyKey;
    await dispose?.();
    dispose = undefined;
    const reopened = await view();
    await fill("Changed after reopening");
    await save();
    await reopened.settle();
    expect(state.createCommandResult).toHaveBeenCalledWith(commandKey);
    expect(state.create).toHaveBeenCalledTimes(1);
    expect(state.saved).toHaveBeenCalledWith({ id: "persisted-ticket", protocol: "000002" });
    expect(sessionStorage.length).toBe(0);
  });
  it("loads internal ticket choices without requesting conversations when Chat is disabled", async () => {
    await view(false);
    expect(state.conversations).not.toHaveBeenCalled();
  });
});
