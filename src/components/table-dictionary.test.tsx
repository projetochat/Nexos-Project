// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { it, expect, vi, afterEach, beforeEach } from "vitest";
const state = vi.hoisted(() => ({
  user: {
    id: "u",
    empresaId: "t",
    roleKey: "tenant_admin",
    permissions: ["central.access", "settings.manage", "platform.table_dictionary.read"],
  },
  get: vi.fn(),
  guard: vi.fn(),
}));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (s: TestSessionSelector) => s({ user: state.user }),
  captureUnifiedSessionRequestGuard: () => state.guard,
}));
vi.mock("@/lib/table-dictionary-api", () => ({ getTableDictionary: state.get }));
import { TableDictionary } from "./table-dictionary";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;
beforeEach(() => {
  vi.clearAllMocks();
  state.user.roleKey = "tenant_admin";
  state.user.permissions = ["central.access", "settings.manage", "platform.table_dictionary.read"];
  state.get.mockResolvedValue({
    tables: [
      {
        model: "Customer",
        name: "customers",
        schema: "public",
        description: "Cadastro compartilhado",
        screens: [{ route: "/cadastros/clientes", source: "route" }],
        fields: [
          {
            name: "name",
            column: "name",
            type: "String",
            required: true,
            list: false,
            id: false,
            unique: false,
            default: null,
            description: "Nome do cliente",
          },
        ],
      },
      {
        model: "Contact",
        name: "contacts",
        schema: "public",
        description: "Contatos",
        screens: [],
        fields: [],
      },
    ],
    customFields: [
      {
        id: "f",
        label: "Segmento",
        table: "CUSTOMERS",
        type: "TEXT",
        qualifiedVariableKey: "cliente.segmento",
        required: false,
        tabName: "Geral",
        groupName: "",
      },
    ],
  });
});
afterEach(() => {
  if (root) React.act(() => root.unmount());
  host?.remove();
});
async function render() {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await React.act(async () => {
    root.render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <TableDictionary />
      </QueryClientProvider>,
    );
    await Promise.resolve();
  });
  await React.act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
}
it.each(["central.access", "settings.manage"])("does not query without %s", async (permission) => {
  state.user.permissions = state.user.permissions.filter((p) => p !== permission);
  await render();
  expect(state.get).not.toHaveBeenCalled();
  expect(host.textContent).toContain("não possui acesso");
});
it("denies Portal even with grants", async () => {
  state.user.roleKey = "customer_portal";
  await render();
  expect(state.get).not.toHaveBeenCalled();
});
it("loads metadata, routes and custom field definitions without record values", async () => {
  await render();
  expect(state.get).toHaveBeenCalledOnce();
  expect(state.guard).toHaveBeenCalledOnce();
  expect(host.textContent).toContain("/cadastros/clientes");
  expect(host.textContent).toContain("Nome do cliente");
  expect(host.textContent).toContain("cliente.segmento");
  expect(host.querySelector('nav[aria-label="Tabelas do sistema"]')).not.toBeNull();
});
it("changes selection to another table", async () => {
  await render();
  await React.act(() =>
    [...host.querySelectorAll("nav button")]
      .find((b) => b.textContent?.includes("contacts"))!
      .dispatchEvent(new MouseEvent("click", { bubbles: true })),
  );
  expect(host.textContent).toContain("Sem tela diretamente associada.");
  expect(host.textContent).not.toContain("Nome do cliente");
});
it("shows a failure without cached metadata", async () => {
  state.get.mockRejectedValue(new Error("Unavailable"));
  await render();
  expect(host.querySelector("[role=alert]")?.textContent).toContain("Não foi possível");
  expect(host.textContent).not.toContain("Nome do cliente");
  expect(host.textContent).toContain("Tentar novamente");
});

it("opens fields and returns to the table list without losing selection", async () => {
  await render();
  const nav = host.querySelector("nav")!;
  await React.act(() =>
    [...nav.querySelectorAll("button")].find((b) => b.textContent?.includes("contacts"))!.click(),
  );
  expect(nav.parentElement?.className).toContain("hidden md:block");
  const back = host.querySelector<HTMLButtonElement>('[aria-label="Voltar para tabelas"]')!;
  expect(back).not.toBeNull();
  await React.act(() => back.click());
  expect(nav.parentElement?.className).not.toContain("hidden md:block");
  expect(nav.querySelector('[aria-current="true"]')?.textContent).toContain("contacts");
});

it("uses the shared General configuration grant without a separate table dictionary grant", async () => {
  state.user.permissions = ["central.access", "settings.manage"];
  await render();
  expect(state.get).toHaveBeenCalledOnce();
  expect(host.textContent).toContain("Nome do cliente");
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
