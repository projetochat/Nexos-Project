// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ApiContactCustomField } from "@/lib/trixus-api";
const state = vi.hoisted(() => ({
  user: {
    id: "user-a",
    empresaId: "tenant-a",
    roleKey: "tenant_admin",
    permissions: ["contacts.read", "contacts.update", "contacts.additional_fields.read"],
  },
  fields: [] as import("@/lib/trixus-api").ApiContactCustomField[],
  definitionError: false,
  queries: [] as TestQueryOptions[],
  save: vi.fn(),
  create: vi.fn(),
  getCustomer: vi.fn(),
  reload: vi.fn(),
  customer: {
    id: "customer-a",
    tenantId: "tenant-a",
    nome: "Cliente exemplo",
    personType: "PHYSICAL",
    status: "ACTIVE",
    telefone: "+5562981112222",
    email: "cliente@example.invalid",
    notas: null,
    contato_responsavel: null,
    cor: "#2563eb",
    legalName: null,
    document: null,
    addressFullEnabled: false,
    city: "Goiânia",
    state: "GO",
    country: "Brasil",
    customFields: { "customer-code": "VIP" },
  } as Partial<import("@/lib/trixus-api").ApiCustomer>,
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (options: TestQueryOptions) => {
    state.queries.push(options);
    if (options.queryKey.includes("customer-custom-field-definitions"))
      return {
        data: options.enabled ? state.fields : undefined,
        isPending: false,
        isFetching: false,
        isError: options.enabled && state.definitionError,
        refetch: state.reload,
      };
    return {
      data: options.queryKey.includes("catalog") ? { items: [state.customer] } : [],
      isPending: false,
      isLoading: false,
    };
  },
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (selector: TestSessionSelector) => selector({ user: state.user }),
  captureUnifiedSessionRequestGuard: () => () => undefined,
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: import("react").PropsWithChildren) => <div>{children}</div>,
  PageContainer: ({ children }: import("react").PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("@/components/modal", () => ({
  Modal: ({
    open,
    children,
    footer,
    title,
  }: import("react").ComponentProps<typeof import("@/components/modal").Modal>) =>
    open ? (
      <div role="dialog" aria-label={title}>
        {children}
        {footer}
      </div>
    ) : null,
  ConfirmDialog: () => null,
}));
vi.mock("@/components/international-location-fields", () => ({
  CityAutocomplete: () => null,
  InternationalLocationFields: () => null,
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/lib/trixus-api", async (original) => ({
  ...(await original<typeof import("@/lib/trixus-api")>()),
  crmApi: {
    listCustomers: vi.fn(),
    getCustomer: state.getCustomer,
    updateCustomer: state.save,
    createCustomer: state.create,
    listContactCustomFields: vi.fn(async () => state.fields),
  },
}));
import { ClientesPage, CustomerAdditionalFields } from "./customers";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement;
const field = (patch: Partial<ApiContactCustomField> = {}): ApiContactCustomField => ({
  id: "customer-code",
  tenantId: "tenant-a",
  table: "CUSTOMERS",
  label: "Código do cliente",
  variableKey: "CUSTOMER_CODE",
  type: "text",
  required: false,
  mask: null,
  note: null,
  tabName: "Dados Adicionais",
  groupName: "Comercial",
  options: [],
  position: 0,
  ...patch,
});
beforeEach(() => {
  state.fields = [field()];
  state.definitionError = false;
  state.queries.length = 0;
  state.user = {
    id: "user-a",
    empresaId: "tenant-a",
    roleKey: "tenant_admin",
    permissions: ["contacts.read", "contacts.update", "contacts.additional_fields.read"],
  };
  state.customer.customFields = { "customer-code": "VIP" };
  state.save.mockReset();
  state.create.mockReset();
  state.getCustomer.mockResolvedValue(state.customer);
  state.reload.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  if (root) React.act(() => root!.unmount());
  host.remove();
});
async function mount() {
  await React.act(() => root!.render(<ClientesPage />));
}
async function click(label: string) {
  const button = [...host.querySelectorAll("button")].find(
    (button) => button.getAttribute("title") === label || button.textContent?.trim() === label,
  );
  if (!button) throw Error("Missing action " + label);
  await React.act(async () => {
    button.click();
    await Promise.resolve();
  });
}
it("renders configured types and groups using the shared contact input implementation", async () => {
  const change = vi.fn();
  await React.act(() =>
    root!.render(
      <CustomerAdditionalFields
        fields={[
          field(),
          field({ id: "enabled", type: "checkbox", label: "Autorizado" }),
          field({
            id: "segment",
            type: "list",
            label: "Segmento",
            options: ["Varejo", "Serviços"],
          }),
        ]}
        values={{ "customer-code": "VIP", enabled: true, segment: "Varejo" }}
        onChange={change}
      />,
    ),
  );
  expect(host.textContent).toContain("Dados Adicionais · Comercial");
  expect(host.querySelector<HTMLInputElement>("input")?.value).toBe("VIP");
  expect(host.querySelector<HTMLSelectElement>("select")?.value).toBe("Varejo");
  await React.act(() => host.querySelector<HTMLButtonElement>('[role="switch"]')!.click());
  expect(change).toHaveBeenCalledWith("enabled", false);
});
it("preserves values in edit and sends them with the same customer save", async () => {
  await mount();
  await click("Editar");
  expect(
    host.querySelector('[aria-label="Campos Adicionais do Cliente"] input')?.getAttribute("value"),
  ).toBe("VIP");
  await click("Salvar alterações");
  expect(state.save).toHaveBeenCalledWith(
    "customer-a",
    expect.objectContaining({ customFields: { "customer-code": "VIP" } }),
  );
  expect(host.querySelector("button")?.textContent).not.toBe("Filiais");
});
it("validates a required field before submitting the customer", async () => {
  state.fields = [field({ required: true })];
  state.customer.customFields = {};
  await mount();
  await click("Editar");
  await click("Salvar alterações");
  expect(state.save).not.toHaveBeenCalled();
  expect(host.textContent).toContain("Campo obrigatório.");
});
it("fails safely if definitions cannot load and offers retry", async () => {
  state.definitionError = true;
  await mount();
  await click("Editar");
  expect(host.textContent).toContain("Não foi possível carregar os campos adicionais.");
  expect(
    [...host.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === "Salvar alterações",
    )?.disabled,
  ).toBe(true);
  await click("Tentar novamente");
  expect(state.reload).toHaveBeenCalled();
  expect(state.save).not.toHaveBeenCalled();
});
it("does not expose or submit additional values without read access", async () => {
  state.user = {
    ...state.user,
    roleKey: "agent",
    permissions: ["contacts.read", "contacts.update"],
  };
  await mount();
  await click("Editar");
  expect(host.querySelector('[aria-label="Campos Adicionais do Cliente"]')).toBeNull();
  expect(
    state.queries
      .filter((q) => q.queryKey.includes("customer-custom-field-definitions"))
      .every((q) => q.enabled === false),
  ).toBe(true);
  await click("Salvar alterações");
  expect(state.save).toHaveBeenCalledWith(
    "customer-a",
    expect.not.objectContaining({ customFields: expect.anything() }),
  );
});
it("shows additional values read-only in the customer view and copies them when duplicating", async () => {
  await mount();
  await click("Ver");
  expect(
    host
      .querySelector('[aria-label="Campos Adicionais do Cliente"] fieldset')
      ?.hasAttribute("disabled"),
  ).toBe(true);
  expect(
    host.querySelector<HTMLInputElement>('[aria-label="Campos Adicionais do Cliente"] input')
      ?.value,
  ).toBe("VIP");
  await click("Duplicar");
  expect(state.getCustomer).toHaveBeenCalledWith("customer-a");
  expect(state.create).not.toHaveBeenCalled();
  expect(
    [...host.querySelectorAll("input")].some((input) => input.value === "Cliente exemplo - Cópia"),
  ).toBe(true);
  expect(
    host.querySelector<HTMLInputElement>(
      '[aria-label="Campos Adicionais do Cliente"]:not(:has(fieldset[disabled])) input',
    )?.value,
  ).toBe("VIP");
  await click("Cancelar");
  expect(state.create).not.toHaveBeenCalled();
  expect(state.save).not.toHaveBeenCalled();
});

it("persists both customer classifications and explicitly preserves false when neither is selected", async () => {
  Object.assign(state.customer, { isCustomer: true, isSupplier: true });
  try {
    await mount();
    await click("Editar");
    const toggle = (label: string) =>
      host.querySelector<HTMLButtonElement>(`[role="switch"][aria-label="${label}"]`)!;
    expect(toggle("Cliente").getAttribute("aria-checked")).toBe("true");
    expect(toggle("Fornecedor").getAttribute("aria-checked")).toBe("true");
    await React.act(() => toggle("Cliente").click());
    await React.act(() => toggle("Fornecedor").click());
    await click("Salvar alterações");
    expect(state.save).toHaveBeenCalledWith(
      "customer-a",
      expect.objectContaining({ isCustomer: false, isSupplier: false }),
    );
  } finally {
    delete state.customer.isCustomer;
    delete state.customer.isSupplier;
  }
});
it("preserves the legacy customer classification when the API omits the additive flags", async () => {
  await mount();
  await click("Editar");
  await click("Salvar alterações");
  expect(state.save).toHaveBeenCalledWith(
    "customer-a",
    expect.objectContaining({ isCustomer: true, isSupplier: false }),
  );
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

type TestQueryOptions = {
  queryKey: readonly unknown[];
  enabled?: boolean;
  queryFn?: () => Promise<unknown>;
};
