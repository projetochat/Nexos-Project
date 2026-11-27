// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, it, expect, vi } from "vitest";
const api = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  access: vi.fn(),
  chatOnly: false,
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => options,
  redirect: vi.fn(),
}));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (select: TestSessionSelector) =>
    select({
      user: {
        id: "user-a",
        empresaId: "tenant-a",
        permissions: ["contacts.read", "contacts.update", "settings.manage"],
      },
    }),
  captureUnifiedSessionRequestGuard: () => () => {},
}));
vi.mock("@/lib/trixus-api", () => ({
  crmApi: {
    customFieldCreationAccess: api.access,
    listContactCustomFields: api.list,
    createContactCustomField: api.create,
    updateContactCustomField: api.update,
  },
  TrixusApiError: class extends Error {},
}));
vi.mock("@/components/modal", () => ({
  Modal: ({
    open,
    title,
    children,
    footer,
  }: import("react").ComponentProps<typeof import("@/components/modal").Modal>) =>
    open ? (
      <section role="dialog">
        <h2>{title}</h2>
        {children}
        {footer}
      </section>
    ) : null,
}));
vi.mock("@/components/deletion-confirm-dialog", () => ({ DeletionConfirmDialog: () => null }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/hooks/use-tenant-entitlements", () => ({
  useTenantEntitlements: () => ({
    data: { features: { chat: true, tickets: !api.chatOnly } },
    isSuccess: true,
  }),
  tenantModules: <T,>(features: T) => features,
}));
import { ContactFieldsSettings } from "./configuracoes.campos-contato";
const definition = (id: string, label: string, table?: "CONTACTS" | "CUSTOMERS") => ({
  id,
  label,
  table,
  tenantId: "tenant",
  variableKey: "custom_" + label.toLowerCase(),
  type: "text",
  required: false,
  mask: null,
  note: null,
  tabName: "Dados Adicionais",
  groupName: "",
  options: [],
  position: id === "one" ? 0 : 1,
});
let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement;
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
afterEach(() => {
  if (root) React.act(() => root!.unmount());
  host?.remove();
  root = undefined;
});
beforeEach(() => {
  api.chatOnly = false;
  vi.clearAllMocks();
  api.access.mockResolvedValue({ customerFieldsAllowed: true });
  api.list.mockResolvedValue([
    definition("one", "Segmento"),
    definition("two", "Porte", "CUSTOMERS"),
  ]);
  api.create.mockResolvedValue({ id: "new" });
  api.update.mockResolvedValue({ id: "one" });
});
async function setup() {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await React.act(async () => {
    root!.render(<ContactFieldsSettings />);
    await Promise.resolve();
  });
  return host;
}
function field(container: Element, label: string) {
  const match = [...container.querySelectorAll("label")].find(
    (el) => el.querySelector("span")?.textContent?.trim() === label,
  );
  if (!match) throw Error("MISSING_FIELD:" + label);
  return match;
}
async function change(element: HTMLInputElement | HTMLSelectElement, value: string) {
  await React.act(() => {
    const prototype =
      element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, value);
    element.dispatchEvent(
      new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }),
    );
  });
}
async function click(label: string, container: Element = host) {
  await React.act(async () => {
    [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === label)!.click();
    await Promise.resolve();
  });
}
it("loads both tables in list view without the removed table filter", async () => {
  await setup();
  expect(api.list).toHaveBeenCalledWith("ALL");
  expect([...host.querySelectorAll("th")].map((th) => th.textContent)).toContain("Tabela");
  expect(host.querySelector("tbody")?.textContent).toContain("Segmento");
  expect(host.querySelector("tbody")?.textContent).toContain("Porte");
  expect(
    host.querySelector('button[aria-label="Visualizar campos adicionais em cards"]'),
  ).toBeNull();
});
it("creates customer fields and permits the same label already used by Contacts", async () => {
  await setup();
  await click("Novo Campo");
  const dialog = host.querySelector('[role="dialog"]')!;
  const table = field(dialog, "Tabela *").querySelector("select")!;
  expect(table.value).toBe("CONTACTS");
  await change(table, "CUSTOMERS");
  await change(field(dialog, "Nome *").querySelector("input")!, "Segmento");
  expect(field(dialog, "Variável técnica").querySelector("input")!.value).toBe(
    "{{cliente.segmento}}",
  );
  await click("Salvar", dialog);
  expect(api.create).toHaveBeenCalledWith(
    expect.objectContaining({ table: "CUSTOMERS", label: "Segmento" }),
  );
});
it("locks the table when editing existing definitions", async () => {
  await setup();
  await React.act(() =>
    host.querySelector<HTMLButtonElement>('tbody button[title="Editar"]')!.click(),
  );
  const dialog = host.querySelector('[role="dialog"]')!;
  expect(field(dialog, "Tabela *").querySelector("select")!.disabled).toBe(true);
  expect(field(dialog, "Tabela *").querySelector("select")!.value).toBe("CONTACTS");
});

it("keeps list view and assigns Contacts automatically for Chat-only tenants", async () => {
  api.chatOnly = true;
  api.access.mockResolvedValue({ customerFieldsAllowed: false });
  await setup();
  expect(host.querySelector("tbody")).not.toBeNull();
  expect(
    host.querySelector('button[aria-label="Visualizar campos adicionais em cards"]'),
  ).toBeNull();
  await click("Novo Campo");
  const dialog = host.querySelector('[role="dialog"]')!;
  expect(
    [...dialog.querySelectorAll("label")].some((el) => el.textContent?.includes("Tabela")),
  ).toBe(false);
  await change(field(dialog, "Nome *").querySelector("input")!, "Código externo");
  await click("Salvar", dialog);
  expect(api.create).toHaveBeenCalledWith(expect.objectContaining({ table: "CONTACTS" }));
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
