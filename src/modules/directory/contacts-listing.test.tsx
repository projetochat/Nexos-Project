// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  mobile: false,
  permissions: ["contacts.read", "contacts.create", "contacts.update", "contacts.delete"],
  rows: [] as TestContact[],
  fail: false,
  list: vi.fn(),
  create: vi.fn(),
  writeFile: vi.fn(),
  impact: vi.fn(),
  remove: vi.fn(),
  success: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: { success: state.success, error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));
vi.mock("xlsx", async (original) => ({
  ...(await original<typeof import("xlsx")>()),
  writeFile: state.writeFile,
}));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (s: TestSessionSelector) =>
    s({ user: { id: "test-user", empresaId: "test-tenant", permissions: state.permissions } }),
  captureUnifiedSessionRequestGuard: () => () => undefined,
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: import("react").PropsWithChildren) => <main>{children}</main>,
  PageContainer: ({ children }: import("react").PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  useNavigate: () => vi.fn(),
}));
const shared = vi.hoisted(() => ({
  configuration: {
    search: true,
    instances: true,
    customers: false,
    private: true,
    groups: true,
    unread: true,
    contactFields: [] as string[],
  },
  catalog: [] as import("@/lib/chat-filter-configuration").ChatContactFilterField[],
}));
vi.mock("@/hooks/use-chat-filter-configuration", () => ({
  useChatFilterConfiguration: () => ({
    data: {
      configuration: shared.configuration,
      defaults: { ...shared.configuration, instances: true, contactFields: ["tags"] },
    },
    isError: false,
  }),
  useChatContactFilterCatalog: () => ({ data: shared.catalog, isError: false }),
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => state.mobile }));
vi.mock("@/components/active-conversation-orchestrator", () => ({
  ActiveConversationOrchestrator: () => null,
}));
vi.mock("@/lib/trixus-api", async (original) => ({
  ...(await original<typeof import("@/lib/trixus-api")>()),
  crmApi: {
    listContacts: state.list,
    createContact: state.create,
    contactDeletionImpact: state.impact,
    deleteContact: state.remove,
    listCustomers: vi.fn(async () => ({ items: [] })),
    contactOptions: vi.fn(async () => ({ tags: [], departments: [], profiles: [], instances: [] })),
    listContactCustomFields: vi.fn(async () => []),
    listCustomerBranches: vi.fn(async () => []),
    listCustomerDepartments: vi.fn(async () => []),
  },
}));
import { ContatosPage } from "./contacts";
import * as XLSX from "xlsx";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let host: HTMLDivElement, root: ReturnType<typeof createRoot>, qc: QueryClient;
beforeEach(() => {
  state.mobile = false;
  shared.configuration.instances = true;
  shared.configuration.customers = false;
  shared.configuration.contactFields = [];
  shared.catalog = [];
  localStorage.clear();
  state.writeFile.mockReset();
  state.permissions = ["contacts.read", "contacts.create", "contacts.update", "contacts.delete"];
  state.rows = [
    {
      id: "contact-a",
      tenantId: "test-tenant",
      nome: "Aurora Exemplo",
      telefone: "5562999990000",
      normalizedPhone: "5562999990000",
      email: "aurora@example.invalid",
      active: true,
      customer_id: null,
      customer: null,
      instanceIds: [],
      instancia: null,
      tags: [],
      contactProfileId: null,
      contactProfile: null,
      customFields: {},
      avatar_url: null,
    },
  ];
  state.fail = false;
  state.list.mockReset().mockImplementation(async () => {
    if (state.fail) throw Error("Failure");
    return { items: state.rows, total: state.rows.length, totalPages: 1 };
  });
  state.create.mockReset();
  state.success.mockReset();
  state.impact.mockReset().mockResolvedValue({
    snapshotToken: "test-snapshot",
    title: "Excluir Contato?",
    prompt: "Excluir contato de teste?",
    record: { name: "Aurora Exemplo", identifiers: [] },
    dependencies: [],
    consequences: [],
    confirmation: { level: "standard", confirmLabel: "Excluir" },
  });
  state.remove.mockReset().mockImplementation(async () => {
    state.rows = [];
    return { status: "deleted" };
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  React.act(() => root.unmount());
  qc.clear();
  host.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});
async function mount() {
  await React.act(async () => {
    root.render(
      <QueryClientProvider client={qc}>
        <ContatosPage />
      </QueryClientProvider>,
    );
    await new Promise((r) => setTimeout(r, 30));
  });
}
async function click(label: string) {
  const b = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.getAttribute("aria-label") === label || b.textContent?.trim() === label,
  );
  expect(b).toBeTruthy();
  await React.act(async () => {
    b!.click();
    await new Promise((r) => setTimeout(r, 20));
  });
}
it("shows all authorized actions, status, toggles and functional server page size", async () => {
  await mount();
  for (const verb of ["Visualizar", "Duplicar", "Editar", "Excluir"])
    expect(document.querySelector(`button[aria-label="${verb} Aurora Exemplo"]`)).not.toBeNull();
  expect(host.querySelector("table")?.textContent).toContain("Ativo");
  expect(host.textContent).toContain("Mostrando 1 de 1");
  const toolbar = host.querySelector('[aria-label="Visualização de contatos"]')!;
  const buttons = [...toolbar.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"));
  expect(buttons.indexOf("Configuração de grade")).toBeLessThan(
    buttons.indexOf("Visualizar contatos em cards"),
  );
  await click("Visualizar contatos em cards");
  expect(
    host.querySelector('[aria-label="Visualizar contatos em cards"]')?.getAttribute("aria-pressed"),
  ).toBe("true");
  expect(host.querySelector("table")).toBeNull();
  const select = host.querySelector<HTMLSelectElement>(
    '[aria-label="Itens por página de contatos"]',
  )!;
  await React.act(() => {
    select.value = "50";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(state.list).toHaveBeenLastCalledWith(expect.objectContaining({ pageSize: 50 }));
});
it("duplicates only into a new unsaved form and requires a new phone identity", async () => {
  await mount();
  await click("Duplicar Aurora Exemplo");
  const dialog = document.querySelector("[role=dialog]")!;
  expect(dialog.textContent).toContain("Novo Contato");
  expect(
    [...dialog.querySelectorAll<HTMLInputElement>("input")].some(
      (i) => i.value === "Aurora Exemplo - Cópia",
    ),
  ).toBe(true);
  expect(
    dialog.querySelector<HTMLInputElement>('input[placeholder="(00) 00000-0000"]')?.value,
  ).toBe("");
  expect(dialog.querySelector<HTMLInputElement>("input[type=email]")?.value).toBe("");
  expect(dialog.textContent).not.toContain("Criado:");
  expect(state.create).not.toHaveBeenCalled();
  expect(state.rows[0].telefone).toBe("5562999990000");
});
it("hides duplicate without creation permission and omits footer for empty results", async () => {
  state.permissions = ["contacts.read"];
  state.rows = [];
  await mount();
  expect(host.querySelector('button[title="Duplicar"]')).toBeNull();
  expect(host.querySelector("[data-contacts-list-footer]")).toBeNull();
  expect(host.textContent).toContain("Nenhum contato encontrado.");
});
it("offers retry after a failed read and recovers without creating records", async () => {
  state.fail = true;
  await mount();
  expect(host.querySelector("[role=alert]")?.textContent).toContain("Não foi possível");
  state.fail = false;
  await click("Tentar novamente");
  expect(host.querySelector("table")?.textContent).toContain("Aurora Exemplo");
  expect(host.querySelector("[role=alert]")).toBeNull();
  expect(state.create).not.toHaveBeenCalled();
});

it("submits a duplicated draft only through create, using a new phone and no source id", async () => {
  state.create.mockResolvedValue({ ...state.rows[0], id: "new-contact", lifecycle: "created" });
  await mount();
  await click("Duplicar Aurora Exemplo");
  const input = document.querySelector<HTMLInputElement>(
    '[role=dialog] input[placeholder="(00) 00000-0000"]',
  )!;
  await React.act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      input,
      "62988887777",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const save = [...document.querySelectorAll<HTMLButtonElement>("[role=dialog] button")].find((b) =>
    /Cadastrar contato|^Salvar/.test(b.textContent?.trim() || ""),
  )!;
  await React.act(async () => {
    save.click();
    await new Promise((r) => setTimeout(r, 20));
  });
  expect(state.create).toHaveBeenCalledTimes(1);
  expect(state.create).toHaveBeenCalledWith(
    expect.objectContaining({ name: "Aurora Exemplo - Cópia", phone: "+5562988887777" }),
  );
  expect(state.create.mock.calls[0][0]).not.toHaveProperty("id");
  expect(state.rows[0].telefone).toBe("5562999990000");
});

it("uses Salvar alterações only for an existing contact and Salvar for a new draft", async () => {
  await mount();
  await click("Editar Aurora Exemplo");
  expect(
    [...document.querySelectorAll("[role=dialog] button")].some(
      (b) => b.textContent?.trim() === "Salvar alterações",
    ),
  ).toBe(true);
  expect(state.create).not.toHaveBeenCalled();
});

it("exports the displayed page to Excel before Cards without requiring selection or fetching extra records", async () => {
  state.rows[0].nome = "=Nome literal";
  await mount();
  const calls = state.list.mock.calls.length;
  const toolbar = host.querySelector('[aria-label="Visualização de contatos"]')!;
  const buttons = [...toolbar.querySelectorAll("button")];
  const exporter = buttons.find((b) => b.getAttribute("aria-label") === "Exportar Excel")!;
  expect(exporter).toBeTruthy();
  expect(exporter.textContent?.trim()).toBe("");
  expect(exporter.title).toBe("Exportar Excel");
  expect(buttons.indexOf(exporter)).toBeLessThan(
    buttons.findIndex((b) => b.getAttribute("aria-label") === "Visualizar contatos em cards"),
  );
  await click("Exportar Excel");
  expect(state.writeFile).toHaveBeenCalledTimes(1);
  expect(state.list.mock.calls.length).toBe(calls);
  const [book, name] = state.writeFile.mock.calls[0];
  expect(name).toMatch(/^contatos-\d{4}-\d{2}-\d{2}\.xlsx$/);
  const sheet = book.Sheets.Contatos;
  expect(XLSX.utils.sheet_to_json(sheet, { header: 1 })).toEqual(
    expect.arrayContaining([expect.arrayContaining(["=Nome literal"])]),
  );
  expect(sheet.A2.t).toBe("s");
  expect(sheet.A2.f).toBeUndefined();
});
it("hides screen export for an empty page", async () => {
  state.rows = [];
  await mount();
  expect(
    [...host.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.getAttribute("aria-label") === "Exportar Excel",
    ),
  ).toBeUndefined();
  expect(state.writeFile).not.toHaveBeenCalled();
});

it("blocks screen export after a failed read", async () => {
  state.fail = true;
  await mount();
  const b = [...host.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.getAttribute("aria-label") === "Exportar Excel",
  );
  expect(b).toBeUndefined();
  expect(state.writeFile).not.toHaveBeenCalled();
});
it("hides screen export without contacts.read", async () => {
  state.permissions = [];
  await mount();
  expect(
    [...host.querySelectorAll("button")].some(
      (b) => b.getAttribute("aria-label") === "Exportar Excel",
    ),
  ).toBe(false);
  expect(state.writeFile).not.toHaveBeenCalled();
});

it("keeps the independent contact tag filter functional and clears it", async () => {
  shared.configuration.contactFields = [];
  shared.catalog = [
    {
      id: "tags",
      label: "Etiquetas",
      available: true,
      options: [{ value: "profile-a", label: "Gestor" }],
    },
  ];
  await mount();
  await React.act(async () =>
    document.querySelector<HTMLButtonElement>('[role=combobox][aria-label="Etiquetas"]')!.click(),
  );
  await React.act(async () => {
    [...document.querySelectorAll<HTMLButtonElement>("[role=option]")]
      .find((option) => option.textContent === "Gestor")!
      .click();
    await new Promise((r) => setTimeout(r, 20));
  });
  expect(JSON.parse(state.list.mock.calls.at(-1)![0].contactFilters)).toEqual({
    tags: "profile-a",
  });
  await click("Limpar filtros");
  expect(state.list.mock.calls.at(-1)![0].contactFilters).toBeUndefined();
  expect(state.create).not.toHaveBeenCalled();
});

it("preserves contact selection when only Chat filter configuration changes", async () => {
  await mount();
  await React.act(() =>
    host.querySelector<HTMLInputElement>('[aria-label="Selecionar Aurora Exemplo"]')!.click(),
  );
  const all = [...host.querySelectorAll("label")]
    .find((label) => label.textContent?.trim() === "Marcar todos os registros")!
    .querySelector<HTMLInputElement>("input")!;
  await React.act(() => all.click());
  expect(all.checked).toBe(true);
  shared.configuration.instances = false;
  await mount();
  expect(host.textContent).toContain("selecionado(s)");
  expect(state.create).not.toHaveBeenCalled();
});

it("omits the removed mobile ordering toolbar button on an empty page", async () => {
  state.mobile = true;
  state.rows = [];
  await mount();
  expect(document.querySelector('button[aria-label="Ordenar contatos"]')).toBeNull();
});
it("omits the removed mobile ordering toolbar button with records too", async () => {
  state.mobile = true;
  await mount();
  expect(document.querySelector('button[aria-label="Ordenar contatos"]')).toBeNull();
});

it("deletes a confirmed contact once and refreshes without an extra success message", async () => {
  await mount();
  await click("Excluir Aurora Exemplo");
  expect(state.remove).not.toHaveBeenCalled();
  expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
  await click("Excluir");
  expect(state.remove).toHaveBeenCalledTimes(1);
  expect(state.impact).toHaveBeenCalledTimes(2);
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(state.success).not.toHaveBeenCalled();
  expect(host.textContent).toContain("0 registros.");
});

it("sorts department by its displayed fallback across all pages before rendering", async () => {
  const base = state.rows[0];
  state.rows = [
    {
      ...base,
      id: "z",
      nome: "Zélia",
      customerDepartment: { name: "Zeta" },
      effectiveDepartment: { name: "Alpha" },
    },
    {
      ...base,
      id: "a",
      nome: "Ana",
      customerDepartment: null,
      effectiveDepartment: { name: "Beta" },
    },
  ];
  state.list.mockImplementation(async (params) =>
    params.pageSize === 100
      ? {
          items: [state.rows[params.page - 1]],
          total: 2,
          page: params.page,
          pageSize: 100,
          totalPages: 2,
        }
      : { items: state.rows, total: 2, totalPages: 1 },
  );
  await mount();
  await click("Configuração de grade");
  await click("Exibir coluna Departamento");
  const first = () => host.querySelector("tbody tr")?.textContent;
  expect(first()).toContain("Zélia");
  await click("Ordenar por Departamento");
  expect(first()).toContain("Ana");
  expect(state.list).toHaveBeenCalledWith(
    expect.objectContaining({ page: 2, pageSize: 100, sortBy: "name" }),
  );
  await click("Ordenar por Departamento");
  expect(first()).toContain("Zélia");
  await click("Ordenar por Departamento");
  expect(state.list).toHaveBeenLastCalledWith(
    expect.objectContaining({ page: 1, pageSize: 25, sortBy: "name", sortDirection: "asc" }),
  );
  expect(state.create).not.toHaveBeenCalled();
});

it("ignores an older complete-collection response after a newer header selection", async () => {
  const old = { ...state.rows[0], nome: "Resposta antiga", effectiveDepartment: { name: "Zeta" } };
  let resolveOld:
    | ((value: {
        items: TestContact[];
        page: number;
        pageSize: number;
        total: number;
        totalPages: number;
      }) => void)
    | undefined;
  state.list.mockImplementation(async (params) =>
    params.pageSize === 100
      ? new Promise((resolve) => {
          resolveOld = resolve;
        })
      : { items: state.rows, total: state.rows.length, totalPages: 1 },
  );
  await mount();
  await click("Configuração de grade");
  await click("Exibir coluna Departamento");
  await click("Ordenar por Departamento");
  expect(resolveOld).toBeTruthy();
  state.rows = [{ ...state.rows[0], nome: "Resposta atual" }];
  await click("Ordenar por Nome");
  expect(host.querySelector("tbody tr")?.textContent).toContain("Resposta atual");
  await React.act(async () => {
    resolveOld!({ items: [old], page: 1, pageSize: 100, total: 1, totalPages: 1 });
    await new Promise((r) => setTimeout(r, 20));
  });
  expect(host.querySelector("tbody tr")?.textContent).toContain("Resposta atual");
  expect(host.querySelector("tbody tr")?.textContent).not.toContain("Resposta antiga");
});

it("hides Departamento and Perfil by default and allows showing their linked values", async () => {
  state.rows[0].contactProfile = { id: "manager", nome: "Gestor" };
  await mount();
  expect(host.querySelector('button[aria-label="Ordenar por Empresa"]')).not.toBeNull();
  for (const label of ["Departamento", "Perfil"])
    expect(host.querySelector(`button[aria-label="Ordenar por ${label}"]`)).toBeNull();
  await click("Configuração de grade");
  await click("Exibir coluna Departamento");
  await click("Exibir coluna Perfil");
  for (const label of ["Departamento", "Perfil"])
    expect(host.querySelector(`button[aria-label="Ordenar por ${label}"]`)).not.toBeNull();
  expect(host.querySelector("thead")?.textContent).not.toContain("do Contato");
  expect(host.querySelector("tbody")?.textContent).toContain("Gestor");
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

type TestContact = Omit<
  Partial<import("@/lib/trixus-api").ApiContact>,
  "customerDepartment" | "effectiveDepartment" | "contactProfile"
> & {
  customerDepartment?: { name: string } | null;
  effectiveDepartment?: { name: string } | null;
  contactProfile?: { id: string; nome: string } | null;
};

it("closes grid configuration after restoring defaults", async () => {
  await mount();
  await click("Configuração de grade");
  await click("Exibir coluna Departamento");
  expect(host.querySelector('button[aria-label="Ordenar por Departamento"]')).not.toBeNull();
  await click("Restaurar grade");
  expect(document.querySelector('input[placeholder="Buscar campo..."]')).toBeNull();
  expect(host.querySelector('button[aria-label="Ordenar por Departamento"]')).toBeNull();
  expect(state.success).toHaveBeenCalled();
});
