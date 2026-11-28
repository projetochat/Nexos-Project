import { displayDateTime } from "@/lib/format";
// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, it, expect, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  permissions: [
    "central.access",
    "platform.finance.read",
    "platform.finance.update",
    "platform.subscriptions.read",
  ],
  list: vi.fn(),
  detail: vi.fn(),
  save: vi.fn(),
  attach: vi.fn(),
  catalogs: vi.fn(),
  customers: vi.fn(),
  subscriptions: vi.fn(),
  invoices: vi.fn(),
}));
vi.mock("@/components/admin-shell", () => ({
  AdminContainer: ({ children }: import("react").PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("@/lib/session", () => ({
  useSession: (selector: TestSessionSelector) =>
    selector({ user: { permissions: mocks.permissions, roleKey: "admin" } }),
}));
vi.mock("@/routes/admin.financeiro", () => ({ InvoiceForm: () => null, InvoiceView: () => null }));
vi.mock("@/lib/trixus-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/trixus-api")>()),
  platformApi: { subscriptions: mocks.subscriptions, invoices: mocks.invoices },
}));
vi.mock("@/lib/financial-ledger", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/financial-ledger")>()),
  financialLedgerApi: {
    list: mocks.list,
    detail: mocks.detail,
    catalogs: mocks.catalogs,
    customers: mocks.customers,
    save: mocks.save,
    attach: mocks.attach,
  },
}));
import { FinancialWorkspace } from "./workspace";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: ReturnType<typeof createRoot>;
// Listing filters use the browser calendar day, not the UTC date near midnight.
const today = new Date();
const now = new Date(today.getTime() - today.getTimezoneOffset() * 60_000).toISOString();
beforeEach(() => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches: false, addEventListener() {}, removeEventListener() {} })),
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  mocks.list.mockResolvedValue([
    {
      id: "entry",
      requestId: "old",
      number: "LAN-1",
      nature: "RECEIPT",
      customerId: "customer",
      customerNameSnapshot: "Customer",
      categoryId: "cat",
      categorySnapshot: "Services",
      costCenterId: "center",
      costCenterSnapshot: "Operations",
      paymentMethodId: "method",
      paymentMethodSnapshot: "PIX",
      currency: "BRL",
      issuedAt: now,
      dueAt: now,
      competence: now.slice(0, 7),
      recurring: false,
      subtotalCents: 10000,
      discountCents: 0,
      interestCents: 0,
      fineCents: 0,
      totalCents: 10000,
      status: "OPEN",
      revision: 1,
      createdAt: now,
      notes: "Origin",
    },
  ]);
  mocks.catalogs.mockResolvedValue([]);
  mocks.customers.mockResolvedValue([]);
  mocks.subscriptions.mockResolvedValue({ items: [] });
  mocks.invoices.mockResolvedValue({ items: [], totalPages: 1 });
});
afterEach(() => {
  React.act(() => root?.unmount());
  document.body.innerHTML = "";
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});
async function render() {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await React.act(async () => {
    root.render(<FinancialWorkspace />);
    await new Promise((r) => setTimeout(r, 30));
  });
}
it("opens a reviewable copy and cancelling never writes an entry or attachment", async () => {
  await render();
  const duplicate = document.querySelector<HTMLButtonElement>('button[aria-label="Duplicar"]');
  expect(duplicate).not.toBeNull();
  await React.act(() => duplicate!.click());
  expect(document.body.textContent).toContain("Novo Lançamento Financeiro");
  expect(document.querySelector("textarea")?.value).toContain("cópia");
  expect(mocks.save).not.toHaveBeenCalled();
  const cancel = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.textContent?.trim() === "Cancelar",
  );
  expect(cancel).toBeTruthy();
  await React.act(() => cancel!.click());
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.attach).not.toHaveBeenCalled();
});

it("shows reference entry sections and searchable colored catalogs without writing on open", async () => {
  await render();
  await React.act(() =>
    [...document.querySelectorAll<HTMLButtonElement>("button")]
      .find((b) => b.textContent?.trim() === "Nova Fatura")!
      .click(),
  );
  expect(
    [...document.querySelectorAll(".financial-entry-form h3")].map((e) => e.textContent),
  ).toEqual(["Informações principais", "Datas", "Valores", "Observações", "Anexos"]);
  const toggle = document.querySelector<HTMLButtonElement>(
    'button[aria-label="Abrir lista de Natureza"]',
  )!;
  await React.act(() => toggle.click());
  const list = document.querySelector('[role="listbox"][aria-label="Resultados de Natureza"]')!;
  expect(list.textContent).toContain("Mensalidade");
  expect(list.querySelector("svg")).not.toBeNull();
  expect(document.querySelector('button[role="switch"]')).not.toBeNull();
  expect(mocks.save).not.toHaveBeenCalled();
  await React.act(() =>
    [...document.querySelectorAll<HTMLButtonElement>("button")]
      .find((b) => b.textContent?.trim() === "Adicionar natureza")!
      .click(),
  );
  expect(document.body.textContent).toContain("Categorias / Naturezas");
  expect(
    document.querySelector('[role="listbox"][aria-label="Resultados de Natureza"]'),
  ).toBeNull();
  expect(document.querySelector('button[aria-label="Editar Mensalidade"]')).not.toBeNull();
  await React.act(() =>
    document.querySelector<HTMLButtonElement>('button[aria-label="Editar Mensalidade"]')!.click(),
  );
  expect(
    document.querySelectorAll('[role="radiogroup"][aria-label="Aplicável a"] [role="radio"]')
      .length,
  ).toBe(3);
  expect(mocks.save).not.toHaveBeenCalled();
});

it("fills Valor baixa with the net amount when status becomes Paga", async () => {
  await render();
  await React.act(() =>
    document.querySelector<HTMLButtonElement>('button[aria-label="Editar"]')!.click(),
  );
  const paidValue = () =>
    document.querySelector<HTMLInputElement>('input[aria-label="Valor baixa"]')!;
  expect(paidValue().value).toBe("0,00");
  const pending = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.textContent?.trim() === "Pendente",
  )!;
  await React.act(() => pending.click());
  const paid = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (b) => b.textContent?.trim() === "Paga",
  )!;
  await React.act(() => paid.click());
  expect(paidValue().value).toBe("100,00");
  expect(paidValue().readOnly).toBe(true);
  expect(mocks.save).not.toHaveBeenCalled();
});

it("keeps default columns and allows hiding and restoring a grid column", async () => {
  await render();
  for (const label of ["Natureza", "Forma de pagamento", "Desconto", "Juro/Multa"])
    expect(document.querySelector("table thead")?.textContent).not.toContain(label);
  await React.act(() =>
    document
      .querySelector<HTMLButtonElement>('button[aria-label="Configuração de grade"]')!
      .click(),
  );
  const checkbox = document.querySelector<HTMLButtonElement>(
    'button[role="switch"][aria-label="Natureza"]',
  )!;
  await React.act(() => checkbox.click());
  expect(document.querySelector("table thead")?.textContent).toContain("Natureza");
  await React.act(() =>
    [...document.querySelectorAll<HTMLButtonElement>("button")]
      .find((b) => b.textContent === "Restaurar grade")!
      .click(),
  );
  for (const label of ["Natureza", "Forma de pagamento", "Desconto", "Juro/Multa"])
    expect(document.querySelector("table thead")?.textContent).not.toContain(label);
  expect(document.querySelector('button[role="switch"][aria-label="Natureza"]')).toBeNull();
  expect(mocks.save).not.toHaveBeenCalled();
});

it("keeps sorting on headers without the removed standalone ordering button", async () => {
  await render();
  expect(document.querySelector('button[aria-label="Ordenar registros"]')).toBeNull();
  expect(document.querySelector('button[aria-label="Ordenar por Cliente"]')).not.toBeNull();
  expect(mocks.save).not.toHaveBeenCalled();
});

it("cycles header ordering ascending descending and original", async () => {
  await render();
  const button = document.querySelector<HTMLButtonElement>(
    'button[aria-label="Ordenar por Cliente"]',
  )!;
  const header = button.closest("th")!;
  expect(header.getAttribute("aria-sort")).toBe("none");
  await React.act(() => button.click());
  expect(header.getAttribute("aria-sort")).toBe("ascending");
  await React.act(() => button.click());
  expect(header.getAttribute("aria-sort")).toBe("descending");
  await React.act(() => button.click());
  expect(header.getAttribute("aria-sort")).toBe("none");
  expect(mocks.save).not.toHaveBeenCalled();
});

it("shows dates, original and net values in the card without discount or charges", async () => {
  mocks.list.mockResolvedValue([]);
  mocks.invoices.mockResolvedValue({
    items: [
      {
        id: "invoice-charges",
        number: "INV-TEST",
        currency: "BRL",
        createdAt: now,
        dueAt: now,
        subtotalCents: 10000,
        discountCents: 0,
        totalCents: 10700,
        paidCents: 0,
        status: "OPEN",
        financialDetails: { interestCents: 300, fineCents: 400 },
        client: { name: "Invoice customer" },
      },
    ],
    totalPages: 1,
  });
  await render();
  await React.act(() =>
    document.querySelector<HTMLButtonElement>('button[aria-label="Cards"]')!.click(),
  );
  const charges = [...document.querySelectorAll("span")].find(
    (el) => el.firstChild?.textContent === "Juro/Multa",
  );
  expect(charges).toBeUndefined();
  expect(document.body.textContent).toContain("Vlr Original");
  expect(document.body.textContent).toContain("Dt. Emissão");
  expect(document.body.textContent).toContain("Dt. Vencimento");
});

it.each([
  { status: "PAID", paidCents: undefined, expected: "R$ 100,00" },
  { status: "OPEN", paidCents: 2500, expected: "R$ 25,00" },
])("shows actual settlement in detail: $status", async ({ status, paidCents, expected }) => {
  const entry = { ...(await mocks.list())[0], status, paidCents };
  mocks.list.mockResolvedValue([entry]);
  mocks.detail.mockResolvedValue(entry);
  await render();
  await React.act(async () =>
    document.querySelector<HTMLButtonElement>('button[aria-label="Visualizar"]')!.click(),
  );
  const label = [...document.querySelectorAll("span")].find(
    (el) => el.textContent === "Valor pago",
  );
  expect(label?.parentElement?.nextElementSibling?.textContent).toBe(expected);
});

it("selects and clears visible financial rows without changing financial data", async () => {
  await render();
  const all = document.querySelector<HTMLInputElement>(
    'input[aria-label="Selecionar registros desta página"]',
  )!;
  const row = document.querySelector<HTMLInputElement>('tbody input[type="checkbox"]')!;
  expect(all.checked).toBe(false);
  expect(row.checked).toBe(false);
  await React.act(() => all.click());
  expect(all.checked).toBe(true);
  expect(row.checked).toBe(true);
  await React.act(() => row.click());
  expect(row.checked).toBe(false);
  expect(all.checked).toBe(false);
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.attach).not.toHaveBeenCalled();
});

it("shows persisted creation and edit dates only for editing, not a duplicate", async () => {
  const row = {
    ...(await mocks.list())[0],
    createdAt: "2026-11-13T15:20:00Z",
    updatedAt: "2026-11-16T23:59:00Z",
  };
  mocks.list.mockResolvedValue([row]);
  await render();
  await React.act(() =>
    document.querySelector<HTMLButtonElement>('button[aria-label="Editar"]')!.click(),
  );
  expect(document.body.textContent).toContain("Criado:");
  expect(document.body.textContent).toContain(displayDateTime(row.updatedAt));
  await React.act(() =>
    [...document.querySelectorAll<HTMLButtonElement>("button")]
      .find((b) => b.textContent === "Cancelar")!
      .click(),
  );
  await React.act(() =>
    document.querySelector<HTMLButtonElement>('button[aria-label="Duplicar"]')!.click(),
  );
  expect(document.body.textContent).not.toContain("Criado:");
  expect(document.body.textContent).not.toContain("Editado:");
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
