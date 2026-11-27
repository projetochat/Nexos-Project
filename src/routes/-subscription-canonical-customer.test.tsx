// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, it, expect, vi } from "vitest";
const api = vi.hoisted(() => ({ options: vi.fn(), save: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  Link: ({ children }: import("react").PropsWithChildren) => <a>{children}</a>,
}));
vi.mock("@/components/admin-shell", () => ({
  AdminContainer: ({ children }: import("react").PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("@/components/central-action", () => ({
  CentralAction: ({ children }: import("react").PropsWithChildren) => <>{children}</>,
}));
vi.mock("@/lib/unified-session-runtime", () => ({
  captureUnifiedSessionRequestGuard: () => () => {},
}));
vi.mock("@/lib/trixus-api", () => ({
  platformApi: { subscriptionCustomerOptions: api.options, createCustomerSubscription: api.save },
}));
import { CreateForm } from "./admin.assinaturas";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const customer = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Cliente do cadastro Geral",
  responsibleContactName: "Responsável Geral",
  email: "general@example.invalid",
  rootCustomerLink: null,
  commercialProfile: null,
};
const plans = [
  { id: "plan-a", name: "Básico", status: "ACTIVE", priceCents: 30000, billingPeriod: "MONTHLY" },
] as never;
let root: ReturnType<typeof createRoot> | undefined;
const saved = vi.fn();
beforeEach(() => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    })),
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  if (root) React.act(() => root!.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});
async function settle() {
  await React.act(async () => {
    await new Promise((r) => setTimeout(r, 15));
  });
}
async function render(
  options: Array<
    Omit<typeof customer, "commercialProfile"> & {
      commercialProfile: Partial<
        NonNullable<import("@/lib/trixus-api").PlatformRootCustomerOption["commercialProfile"]>
      > | null;
    }
  > = [customer],
  failure = false,
) {
  if (failure) api.options.mockRejectedValue(new Error("Sem permissão de leitura de Clientes"));
  else api.options.mockResolvedValue({ items: options, totalPages: 2 });
  api.save.mockResolvedValue({ id: "subscription-a" });
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await React.act(() =>
    root!.render(<CreateForm open plans={plans} onClose={() => {}} onSaved={saved} />),
  );
  await settle();
  await settle();
}
function button(label: string) {
  return [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.textContent?.trim() === label,
  )!;
}
async function openCustomers() {
  await React.act(() => document.querySelector<HTMLInputElement>("[role=combobox]")!.focus());
}
async function selectCustomer(id: string) {
  await openCustomers();
  await React.act(() => document.querySelector<HTMLButtonElement>(`[role=option]`)!.click());
  await settle();
  await chooseContract();
}
async function chooseContract() {
  const field = [...document.querySelectorAll("label")].find((l) =>
    l.textContent?.startsWith("Plano"),
  )!;
  const select = field.querySelector("select")!;
  await React.act(() => {
    select.value = "plan-a";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const input = document.querySelector<HTMLInputElement>('input[placeholder="Ex.: goldtek"]')!;
  await React.act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      input,
      "cliente-teste",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function responsible(label: string) {
  return [...document.querySelectorAll("label")]
    .find((l) => l.textContent?.startsWith(label))!
    .querySelector("input")!.value;
}
it("consulta Clientes Geral e salva pela identidade canônica sem etapa de vinculação separada", async () => {
  await render();
  expect(api.options).toHaveBeenCalledWith({ q: undefined, page: 1, pageSize: 100 });
  expect(document.querySelector('a[href="/cadastros/clientes"]')).toBeNull();
  await openCustomers();
  expect(document.querySelector("[role=listbox]")?.textContent).toContain(customer.name);
  await selectCustomer(customer.id);
  expect(responsible("Contato responsável")).toBe("Responsável Geral");
  await React.act(() => button("Salvar").click());
  await settle();
  expect(api.save).toHaveBeenCalledWith(
    customer.id,
    expect.objectContaining({
      requestId: expect.stringMatching(/^[a-f0-9-]{36}$/),
      planId: "plan-a",
      monthlyValueCents: 30000,
      billingPeriod: "MONTHLY",
      tenantSlug: "cliente-teste",
    }),
  );
  expect(saved).toHaveBeenCalledOnce();
});
it("preserva o destinatário protegido de um cliente com perfil comercial", async () => {
  await render([
    {
      ...customer,
      email: "email-alterado@example.invalid",
      commercialProfile: {
        id: "legacy-commercial-id",
        status: "ACTIVE",
        responsibleName: "Destinatário aprovado",
        responsibleEmail: "approved@example.invalid",
      },
    },
  ]);
  await selectCustomer(customer.id);
  expect(responsible("Contato responsável")).toBe("Destinatário aprovado");
  expect(responsible("E-mail do responsável")).toBe("approved@example.invalid");
  await React.act(() => button("Salvar").click());
  expect(api.save.mock.calls[0][0]).toBe(customer.id);
});
it("distingue falha de consulta de cadastro vazio e bloqueia gravação", async () => {
  await render([], true);
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("Sem permissão");
  expect(button("Salvar").disabled).toBe(true);
  expect(api.save).not.toHaveBeenCalled();
});
it("não oferece relação comercial cancelada nem a reativa", async () => {
  await render([{ ...customer, commercialProfile: { id: "cancelled", status: "CANCELLED" } }]);
  expect(document.querySelector("select")?.textContent).not.toContain(customer.name);
  expect(api.save).not.toHaveBeenCalled();
});
it("pagina a seleção canônica sem depender dos primeiros cem clientes comerciais", async () => {
  await render();
  await openCustomers();
  await React.act(() => button("Próxima").click());
  await settle();
  expect(api.options).toHaveBeenLastCalledWith({ q: undefined, page: 2, pageSize: 100 });
});
it("não repete automaticamente e conserva a chave em tentativa manual após resultado ambíguo", async () => {
  await render();
  api.save.mockRejectedValueOnce(new Error("Resultado não confirmado"));
  await selectCustomer(customer.id);
  await React.act(() => button("Salvar").click());
  await settle();
  expect(api.save).toHaveBeenCalledOnce();
  const requestId = api.save.mock.calls[0][1].requestId;
  await React.act(() => button("Salvar").click());
  await settle();
  expect(api.save).toHaveBeenCalledTimes(2);
  expect(api.save.mock.calls[1][1].requestId).toBe(requestId);
});

it("abre sem plano automático e permite escolher o tipo Anual", async () => {
  await render();
  const plan = [...document.querySelectorAll("label")]
    .find((l) => l.textContent?.startsWith("Plano"))!
    .querySelector("select")!;
  expect(plan.value).toBe("");
  await selectCustomer(customer.id);
  const type = [...document.querySelectorAll("label")]
    .find((l) => l.textContent?.startsWith("Tipo"))!
    .querySelector("select")!;
  await React.act(() => {
    type.value = "YEARLY";
    type.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await React.act(() => button("Salvar").click());
  expect(api.save).toHaveBeenCalledWith(
    customer.id,
    expect.objectContaining({ billingPeriod: "YEARLY", tenantSlug: "cliente-teste" }),
  );
});
