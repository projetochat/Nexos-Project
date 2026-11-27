// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  user: {
    id: "user-a",
    empresaId: "tenant-a",
    roleKey: "tenant_admin",
    permissions: ["subscriptions.products.read"],
  },
  enabled: true,
  modulesPending: false,
  modulesError: false,
  refetchModules: vi.fn(),
  list: vi.fn(),
  save: vi.fn(),
  detail: vi.fn(),
  action: vi.fn(),
  customers: vi.fn(),
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: React.PropsWithChildren) => <>{children}</>,
  PageContainer: ({ children }: React.PropsWithChildren) => <>{children}</>,
}));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (selector: (value: unknown) => unknown) => selector({ user: state.user }),
}));
vi.mock("@/hooks/use-tenant-entitlements", () => ({
  useTenantEntitlements: () => ({
    data:
      state.modulesPending || state.modulesError
        ? undefined
        : { features: { subscriptions: state.enabled } },
    isPending: state.modulesPending,
    isError: state.modulesError,
    refetch: state.refetchModules,
  }),
}));
vi.mock("./api", () => ({
  subscriptionsApi: {
    list: state.list,
    save: state.save,
    detail: state.detail,
    action: state.action,
  },
}));
vi.mock("@/lib/trixus-api", () => ({ crmApi: { listCustomers: state.customers } }));
import { SubscriptionsPage } from "./page";
let dispose: (() => Promise<void>) | undefined;
afterEach(async () => {
  await dispose?.();
  dispose = undefined;
  vi.clearAllMocks();
  state.enabled = true;
  state.modulesPending = false;
  state.modulesError = false;
  state.user = {
    id: "user-a",
    empresaId: "tenant-a",
    roleKey: "tenant_admin",
    permissions: ["subscriptions.products.read"],
  };
});
async function view(props: React.ComponentProps<typeof SubscriptionsPage> = {}) {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const query = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const render = (nextProps = props) =>
    React.act(async () => {
      root.render(
        <QueryClientProvider client={query}>
          <SubscriptionsPage {...nextProps} />
        </QueryClientProvider>,
      );
    });
  const settle = () =>
    React.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  await render();
  await settle();
  dispose = async () => {
    await React.act(async () => root.unmount());
    query.clear();
    host.remove();
  };
  return { host, render, settle, query };
}
describe("commercial UI access and context", () => {
  it("opens the requested registration tab and follows later URL selections without widening permissions", async () => {
    state.user.permissions = ["subscriptions.products.read", "subscriptions.plans.read"];
    state.list.mockResolvedValue({ items: [], total: 0, page: 1, totalPages: 1 });
    const f = await view({ section: "plans" });
    expect(state.list).toHaveBeenLastCalledWith("plans", 1, expect.any(Object));
    await f.render({ section: "products" });
    await f.settle();
    expect(state.list).toHaveBeenLastCalledWith("products", 1, expect.any(Object));
  });

  it("presents plan cards with the actual composition and BRL fallback without maintenance permissions", async () => {
    state.user.permissions = ["subscriptions.plans.read"];
    const plan = {
      id: "plan-a",
      code: "PRO",
      name: "Plano Pro",
      priceCents: 1234,
      currency: "",
      status: "ACTIVE",
      revision: 3,
      composition: [
        {
          productId: "product-a",
          productName: "Chat",
          items: [
            { id: "item-a", name: "Usuários", kind: "USERS", quantity: 15, unitPriceCents: 100 },
          ],
        },
      ],
    };
    state.list.mockResolvedValue({ items: [plan], total: 1 });
    state.detail.mockResolvedValue(plan);
    const { host, settle } = await view();
    expect(host.querySelector("table")).toBeNull();
    expect(host.textContent).toContain("Plano Pro");
    expect(host.textContent).toContain("Usuários15");
    expect(host.querySelector('[aria-label="Preço do plano"]')?.textContent).toMatch(/R\$\s*12,34/);
    expect(host.textContent).not.toContain("assinaturas vinculadas");
    const buttons = [...host.querySelectorAll("button")];
    expect(
      buttons.some(
        (button) => button.textContent === "Editar" || button.textContent === "Arquivar",
      ),
    ).toBe(false);
    await React.act(async () =>
      buttons.find((button) => button.textContent === "Detalhes")!.click(),
    );
    await settle();
    expect(state.detail).toHaveBeenCalledWith("plans", "plan-a");
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Produtos do plano");
  });
  it("confirms plan card archival with the original revision", async () => {
    state.user.permissions = ["subscriptions.plans.read", "subscriptions.plans.archive"];
    state.list.mockResolvedValue({
      items: [
        {
          id: "plan-a",
          code: "PRO",
          name: "Plano Pro",
          priceCents: 0,
          status: "INACTIVE",
          revision: 7,
          composition: [],
        },
      ],
      total: 1,
    });
    state.action.mockResolvedValue({});
    const { host, settle } = await view();
    expect(host.textContent).toContain("Nenhum produto incluído.");
    await React.act(async () =>
      [...host.querySelectorAll("button")]
        .find((button) => button.textContent === "Arquivar")!
        .click(),
    );
    expect(state.action).not.toHaveBeenCalled();
    await React.act(async () =>
      [...document.querySelector('[role="dialog"]')!.querySelectorAll("button")]
        .find((button) => button.textContent === "Confirmar")!
        .click(),
    );
    await settle();
    expect(state.action).toHaveBeenCalledWith("plans", "plan-a", "archive", {
      expectedRevision: 7,
    });
  });
  it("requests server-side filters, resets pagination and clears filters", async () => {
    state.list.mockResolvedValue({
      items: [{ id: "p", name: "Server result", status: "ACTIVE" }],
      total: 60,
    });
    const { host, settle } = await view();
    await React.act(async () =>
      [...host.querySelectorAll("button")]
        .find((button) => button.textContent === "Próxima")!
        .click(),
    );
    await settle();
    expect(state.list).toHaveBeenLastCalledWith("products", 2, { q: "", status: "" });
    const search = host.querySelector('input[type="search"]') as HTMLInputElement;
    await React.act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        search,
        "Chat",
      );
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await settle();
    expect(state.list).toHaveBeenLastCalledWith("products", 1, { q: "Chat", status: "" });
    expect(host.textContent).toContain("Server result");
    const status = host.querySelector("select")!;
    await React.act(async () => {
      status.value = "SUSPENDED";
      status.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await settle();
    expect(state.list).toHaveBeenLastCalledWith("products", 1, { q: "Chat", status: "SUSPENDED" });
    await React.act(async () =>
      (host.querySelector('[aria-label="Limpar filtros"]') as HTMLButtonElement).click(),
    );
    await settle();
    expect(search.value).toBe("");
    expect(status.value).toBe("");
    expect(state.list).toHaveBeenLastCalledWith("products", 1, { q: "", status: "" });
  });
  it("presents separate general and translated history tabs without technical snapshots", async () => {
    state.user.permissions = ["subscriptions.contracts.read"];
    state.list.mockResolvedValue({
      items: [{ id: "c", code: "C-1", status: "ACTIVE", amountCents: 1000, discountCents: 0 }],
      total: 1,
    });
    state.detail.mockResolvedValue({
      id: "c",
      code: "C-1",
      status: "ACTIVE",
      revision: 2,
      amountCents: 1000,
      discountCents: 0,
      startsAt: "2026-11-03T00:00:00.000Z",
      endsAt: null,
      commercialSnapshot: {
        customer: { name: "Cliente contratado" },
        secretInternal: "NOT_FOR_DISPLAY",
      },
      history: [
        {
          id: "h",
          number: 2,
          action: "UPDATED",
          reason: "Ajuste negociado",
          createdAt: "2026-11-03T13:00:00Z",
          snapshot: { internal: "NOT_FOR_DISPLAY" },
        },
      ],
    });
    const { host, settle } = await view();
    await React.act(async () =>
      [...host.querySelectorAll("button")]
        .find((button) => button.textContent === "Detalhes")!
        .click(),
    );
    await settle();
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.querySelector('[role="tabpanel"]')?.getAttribute("aria-label")).toBe("Geral");
    expect(dialog.textContent).toContain("Cliente contratado");
    expect(dialog.textContent).toContain("03/11/2026");
    expect(dialog.textContent).toContain("Indeterminado");
    expect(dialog.textContent).not.toContain("Ajuste negociado");
    await React.act(async () =>
      [...dialog.querySelectorAll('[role="tab"]')]
        .find((tab) => tab.textContent === "Histórico")!
        .dispatchEvent(new MouseEvent("click", { bubbles: true })),
    );
    expect(dialog.querySelector('[role="tabpanel"]')?.getAttribute("aria-label")).toBe("Histórico");
    expect(dialog.textContent).toContain("Alteração · Revisão 2");
    expect(dialog.textContent).toContain("Ajuste negociado");
    expect(dialog.textContent).not.toContain("UPDATED");
    expect(dialog.textContent).not.toContain("NOT_FOR_DISPLAY");
  });
  it("presents product cards with descriptions and restricts maintenance actions", async () => {
    state.list.mockResolvedValue({
      items: [
        {
          id: "product-a",
          code: "CHAT",
          name: "Chat",
          description: "Atendimento via WhatsApp",
          icon: "MessageCircle",
          status: "SUSPENDED",
          revision: 2,
        },
      ],
      total: 1,
    });
    state.detail.mockResolvedValue({
      id: "product-a",
      code: "CHAT",
      status: "SUSPENDED",
      revision: 2,
    });
    const { host, settle } = await view();
    expect(host.querySelector("table")).toBeNull();
    expect(host.textContent).toContain("Atendimento via WhatsApp");
    expect(host.textContent).toContain("Suspenso");
    const buttons = [...host.querySelectorAll("button")];
    expect(buttons.some((button) => button.textContent === "Editar")).toBe(false);
    expect(buttons.some((button) => button.textContent === "Arquivar")).toBe(false);
    await React.act(async () =>
      buttons.find((button) => button.textContent === "Detalhes")!.click(),
    );
    await settle();
    expect(state.detail).toHaveBeenCalledWith("products", "product-a");
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "Detalhes e histórico",
    );
  });
  it("archives from a product card only after confirmation with the current revision", async () => {
    state.user.permissions = ["subscriptions.products.read", "subscriptions.products.archive"];
    state.list.mockResolvedValue({
      items: [{ id: "product-a", code: "CHAT", name: "Chat", status: "ACTIVE", revision: 4 }],
      total: 1,
    });
    state.action.mockResolvedValue({});
    const { host, settle } = await view();
    await React.act(async () =>
      [...host.querySelectorAll("button")]
        .find((button) => button.textContent === "Arquivar")!
        .click(),
    );
    expect(state.action).not.toHaveBeenCalled();
    const dialog = document.querySelector('[role="dialog"]')!;
    await React.act(async () =>
      [...dialog.querySelectorAll("button")]
        .find((button) => button.textContent === "Confirmar")!
        .click(),
    );
    await settle();
    expect(state.action).toHaveBeenCalledWith("products", "product-a", "archive", {
      expectedRevision: 4,
    });
  });
  it("preserves required field validation when saving from the fixed footer", async () => {
    state.user.permissions = ["subscriptions.products.read", "subscriptions.products.create"];
    state.list.mockResolvedValue({ items: [], total: 0 });
    const { host } = await view();
    const create = [...host.querySelectorAll("button")].find(
      (button) => button.textContent === "Novo registro",
    )!;
    await React.act(async () => create.click());
    const dialog = document.querySelector('[role="dialog"]')!;
    const form = dialog.querySelector("form")!;
    const save = [...dialog.querySelectorAll("button")].find(
      (button) => button.textContent === "Salvar",
    )!;
    expect(form.checkValidity()).toBe(false);
    await React.act(async () => save.click());
    expect(state.save).not.toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  });
  it("keeps form actions in the modal footer and submits the associated form", async () => {
    state.user.permissions = ["subscriptions.products.read", "subscriptions.products.update"];
    const product = {
      id: "product-a",
      code: "CHAT",
      name: "Chat",
      description: "Atendimento",
      status: "ACTIVE",
      revision: 3,
      items: [{ id: "item-a", name: "Usuários", kind: "USERS" }],
    };
    state.list.mockResolvedValue({ items: [product], total: 1 });
    state.save.mockResolvedValue(product);
    const { host, settle } = await view();
    const edit = [...host.querySelectorAll("button")].find(
      (button) => button.textContent === "Editar",
    )!;
    await React.act(async () => edit.click());
    const dialog = document.querySelector('[role="dialog"]')!;
    const form = dialog.querySelector("form")!;
    const save = [...dialog.querySelectorAll("button")].find(
      (button) => button.textContent === "Salvar alterações",
    )!;
    expect(save.closest("form")).toBeNull();
    expect(save.form).toBe(form);
    await React.act(async () => save.click());
    await settle();
    expect(state.save).toHaveBeenCalledWith("products", "product-a", {
      code: "CHAT",
      name: "Chat",
      description: "Atendimento",
      status: "ACTIVE",
      items: [{ id: "item-a", name: "Usuários", kind: "USERS" }],
      expectedRevision: 3,
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
  it.each(["disabled", "portal", "no-permission"])(
    "does not query commercial data for %s access",
    async (condition) => {
      if (condition === "disabled") state.enabled = false;
      if (condition === "portal") state.user.roleKey = "customer_portal";
      if (condition === "no-permission") state.user.permissions = [];
      const { host } = await view();
      expect(host.textContent).toContain("não está disponível");
      expect(state.list).not.toHaveBeenCalled();
    },
  );
  it("isolates tenant caches and does not display a previous tenant while a new query is pending", async () => {
    state.list.mockResolvedValueOnce({
      items: [{ id: "a", code: "A", name: "Private A", status: "ACTIVE" }],
      total: 1,
    });
    let resolve!: (value: unknown) => void;
    state.list.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const { host, render, settle, query } = await view();
    expect(host.textContent).toContain("Private A");
    state.user = { ...state.user, empresaId: "tenant-b" };
    await render();
    expect(host.textContent).not.toContain("Private A");
    expect(host.textContent).toContain("Carregando");
    await React.act(async () =>
      resolve({ items: [{ id: "b", code: "B", name: "Private B", status: "ACTIVE" }], total: 1 }),
    );
    await settle();
    expect(host.textContent).toContain("Private B");
    expect(query.getQueryCache().findAll({ queryKey: ["subscriptions", "tenant-a"] })).toHaveLength(
      1,
    );
    expect(query.getQueryCache().findAll({ queryKey: ["subscriptions", "tenant-b"] })).toHaveLength(
      1,
    );
    expect(host.textContent).not.toContain("Novo registro");
  });
});

describe("stage-five commercial action and state matrix", () => {
  it("preserves module loading/error and retries without querying commerce", async () => {
    state.modulesPending = true;
    const { host, render } = await view();
    expect(host.textContent).toContain("Carregando módulos");
    expect(state.list).not.toHaveBeenCalled();
    state.modulesPending = false;
    state.modulesError = true;
    await render();
    expect(host.textContent).toContain("Não foi possível consultar os módulos");
    await React.act(async () =>
      [...host.querySelectorAll("button")]
        .find((b) => b.textContent === "Tentar novamente")!
        .click(),
    );
    expect(state.refetchModules).toHaveBeenCalledOnce();
    expect(state.list).not.toHaveBeenCalled();
  });
  it.each(["products", "plans", "contracts", "invoices"])(
    "shows the existing empty state for %s without writes",
    async (kind) => {
      state.user.permissions = [`subscriptions.${kind === "invoices" ? "finance" : kind}.read`];
      state.list.mockResolvedValue({ items: [], total: 0 });
      const { host } = await view();
      expect(host.textContent).toContain("Nenhum registro encontrado");
      expect(host.querySelector("table")).toBeNull();
      expect(
        [...host.querySelectorAll("button")].some((b) => b.textContent === "Novo registro"),
      ).toBe(false);
      expect(state.save).not.toHaveBeenCalled();
      expect(state.action).not.toHaveBeenCalled();
    },
  );
  it("retries a failed financial list and preserves page navigation", async () => {
    state.user.permissions = ["subscriptions.finance.read"];
    state.list.mockRejectedValueOnce(new Error("Synthetic unavailable")).mockResolvedValue({
      items: [
        {
          id: "invoice-page",
          name: "Fatura de teste",
          status: "OPEN",
          amountCents: 100,
          currency: "BRL",
          revision: 1,
        },
      ],
      total: 26,
    });
    const { host, settle } = await view();
    expect(host.textContent).toContain("Não foi possível carregar");
    await React.act(async () =>
      [...host.querySelectorAll("button")]
        .find((b) => b.textContent === "Tentar novamente")!
        .click(),
    );
    await settle();
    expect(state.list).toHaveBeenLastCalledWith("invoices", 1, { q: "", status: "" });
    await React.act(async () =>
      [...host.querySelectorAll("button")].find((b) => b.textContent === "Próxima")!.click(),
    );
    await settle();
    expect(state.list).toHaveBeenLastCalledWith("invoices", 2, { q: "", status: "" });
    expect(host.textContent).toContain("Página 2");
  });
  it.each([
    {
      kind: "contracts",
      permission: "subscriptions.contracts.cancel",
      button: "Cancelar",
      action: "cancel",
      extra: { confirm: true },
    },
    {
      kind: "invoices",
      permission: "subscriptions.finance.settle",
      button: "Baixar pagamento",
      action: "status",
      extra: { status: "PAID" },
    },
    {
      kind: "invoices",
      permission: "subscriptions.finance.settle",
      button: "Anular",
      action: "status",
      extra: { status: "VOID" },
    },
  ])(
    "confirms $button with revision and reason and preserves the dialog on conflict",
    async (test) => {
      state.user.permissions = [
        `subscriptions.${test.kind === "invoices" ? "finance" : test.kind}.read`,
        test.permission,
      ];
      state.list.mockResolvedValue({
        items: [
          {
            id: "record-a",
            code: "FIX",
            number: "2026-000001",
            status: test.kind === "invoices" ? "OPEN" : "ACTIVE",
            revision: 4,
            currency: "BRL",
            amountCents: 1000,
            discountCents: 0,
            totalCents: 1000,
          },
        ],
        total: 1,
      });
      state.action.mockRejectedValueOnce(new Error("Conflito de revisão"));
      const { host, settle } = await view();
      await React.act(async () =>
        [...host.querySelectorAll("button")].find((b) => b.textContent === test.button)!.click(),
      );
      const dialog = document.querySelector('[role="dialog"]')!;
      const confirm = [...dialog.querySelectorAll("button")].find(
        (b) => b.textContent === "Confirmar",
      )!;
      expect(confirm.disabled).toBe(true);
      const textarea = dialog.querySelector("textarea")!;
      await React.act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
          textarea,
          "Motivo da operação",
        );
        textarea.dispatchEvent(new Event("input", { bubbles: true }));
        textarea.dispatchEvent(new Event("change", { bubbles: true }));
      });
      expect(confirm.disabled).toBe(false);
      await React.act(async () => confirm.click());
      await settle();
      expect(state.action).toHaveBeenCalledWith(test.kind, "record-a", test.action, {
        expectedRevision: 4,
        ...test.extra,
        reason: "Motivo da operação",
      });
      expect(document.querySelector('[role="dialog"]')).not.toBeNull();
      state.action.mockResolvedValue({});
      await React.act(async () => confirm.click());
      await settle();
      expect(document.querySelector('[role="dialog"]')).toBeNull();
    },
  );
});

it.each([
  { kind: "products", permission: "subscriptions.products.create", button: "Novo registro" },
  { kind: "products", permission: "subscriptions.products.update", button: "Editar" },
  { kind: "products", permission: "subscriptions.products.archive", button: "Arquivar" },
  { kind: "plans", permission: "subscriptions.plans.create", button: "Novo registro" },
  { kind: "plans", permission: "subscriptions.plans.update", button: "Editar" },
  { kind: "plans", permission: "subscriptions.plans.archive", button: "Arquivar" },
  { kind: "contracts", permission: "subscriptions.contracts.create", button: "Novo registro" },
  { kind: "contracts", permission: "subscriptions.contracts.update", button: "Editar" },
  { kind: "contracts", permission: "subscriptions.contracts.cancel", button: "Cancelar" },
  { kind: "invoices", permission: "subscriptions.finance.create", button: "Novo registro" },
  { kind: "invoices", permission: "subscriptions.finance.settle", button: "Baixar pagamento" },
])("exposes $permission only with its own grant", async (test) => {
  const read = `subscriptions.${test.kind === "invoices" ? "finance" : test.kind}.read`;
  state.user.permissions = [read];
  state.list.mockResolvedValue({
    items: [
      {
        id: "matrix-record",
        code: "MATRIX",
        name: "Matriz",
        number: "2026-00001",
        status: test.kind === "invoices" ? "OPEN" : "ACTIVE",
        revision: 1,
        currency: "BRL",
        priceCents: 100,
        amountCents: 100,
        discountCents: 0,
        totalCents: 100,
        items: [],
        composition: [],
      },
    ],
    total: 1,
  });
  const { host, render, settle } = await view();
  expect([...host.querySelectorAll("button")].some((b) => b.textContent === test.button)).toBe(
    false,
  );
  state.user.permissions = [read, test.permission];
  await render();
  await settle();
  expect([...host.querySelectorAll("button")].some((b) => b.textContent === test.button)).toBe(
    true,
  );
  expect(state.save).not.toHaveBeenCalled();
  expect(state.action).not.toHaveBeenCalled();
});

it.each([
  { kind: "plans", area: "plans" },
  { kind: "contracts", area: "contracts" },
  { kind: "invoices", area: "finance" },
])(
  "preserves the read-dependency error for a %s creator without granting extra permissions",
  async (test) => {
    const grants = [`subscriptions.${test.area}.read`, `subscriptions.${test.area}.create`];
    state.user.permissions = grants;
    state.list.mockImplementation(async (kind) => {
      if (kind !== test.kind) throw Error("Leitura não autorizada");
      return { items: [], total: 0 };
    });
    state.customers.mockRejectedValue(Error("Leitura não autorizada"));
    const { host, settle } = await view();
    await React.act(async () =>
      [...host.querySelectorAll("button")].find((b) => b.textContent === "Novo registro")!.click(),
    );
    await settle();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "Verifique suas permissões de leitura",
    );
    expect(state.user.permissions).toEqual(grants);
    expect(state.save).not.toHaveBeenCalled();
  },
);

it("orders the full filtered contract collection and restores default server pagination", async () => {
  state.user.permissions = ["subscriptions.contracts.read"];
  const rows = [
    { id: "z", code: "Z-2", status: "ACTIVE", amountCents: 100, discountCents: 0, currency: "BRL" },
    { id: "a", code: "A-1", status: "ACTIVE", amountCents: 200, discountCents: 0, currency: "BRL" },
  ];
  state.list.mockImplementation(async (_kind, page, filters, pageSize = 25) => ({
    items: pageSize === 100 ? [rows[page - 1]] : rows,
    total: 2,
    page,
    pageSize: pageSize === 100 ? 1 : 25,
  }));
  const { host, settle } = await view({ section: "contracts" });
  const first = () => host.querySelector("tbody tr td")?.textContent;
  const click = async () => {
    await React.act(async () => {
      (host.querySelector('button[aria-label="Ordenar por Código"]') as HTMLButtonElement).click();
    });
    await settle();
    await settle();
  };
  expect(first()).toBe("Z-2");
  await click();
  expect(first()).toBe("A-1");
  expect(state.list).toHaveBeenCalledWith("contracts", 2, { q: "", status: "" }, 100);
  await click();
  expect(first()).toBe("Z-2");
  await click();
  expect(first()).toBe("Z-2");
  expect(state.list).toHaveBeenCalledWith("contracts", 1, { q: "", status: "" });
});
