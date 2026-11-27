// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  permissions: ["chat.configure"],
  chat: true,
  revision: 3,
  instanceCount: 2,
  configuration: {
    search: true,
    instances: true,
    customers: true,
    private: true,
    groups: true,
    unread: true,
  } as import("@/lib/chat-filter-configuration").ChatFilters,
  api: vi.fn(),
}));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (selector: TestSessionSelector) =>
    selector({
      user: {
        id: "user-a",
        empresaId: "tenant-a",
        roleKey: "tenant_admin",
        permissions: state.permissions,
      },
    }),
  moduleSessionQueryKey: () => ["chat", "tenant-a", "user-a"],
  captureUnifiedSessionRequestGuard: () => () => {},
}));
vi.mock("@/hooks/use-tenant-entitlements", () => ({
  useTenantEntitlements: () => ({
    data: { features: { chat: state.chat } },
    isPending: false,
    isError: false,
  }),
  tenantModules: () => ({ chat: state.chat }),
}));
vi.mock("@/lib/trixus-api", () => ({ apiRequest: state.api }));
vi.mock("@/routes/configuracoes.geral", () => ({ GeralPage: () => null }));
import { ChatFilterSettingsPage } from "./chat-filter-settings";
import { CHAT_FILTER_DEFAULTS } from "@/lib/chat-filter-configuration";
let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;
let client: QueryClient;
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
beforeEach(() => {
  state.instanceCount = 2;
  state.permissions = ["chat.configure"];
  state.chat = true;
  state.revision = 3;
  state.configuration = { ...CHAT_FILTER_DEFAULTS };
  state.api.mockReset();
  state.api.mockImplementation(
    async (_path: string, options: Omit<RequestInit, "body"> & { body: string }) => {
      if (_path === "/conversations/contact-filter-catalog")
        return [
          { id: "contactProfile", label: "Perfil do Contato", available: true, options: [] },
          {
            id: "additional:11111111-1111-4111-8111-111111111111",
            label: "Região (adicional)",
            available: true,
            options: [{ value: "Sul", label: "Sul" }],
          },
        ];
      if (options?.method === "PATCH") {
        const body = JSON.parse(options.body);
        if (body.expectedRevision !== state.revision)
          throw Error("Configuração alterada. Recarregue antes de salvar.");
        state.configuration = body.configuration ?? {
          ...CHAT_FILTER_DEFAULTS,
          instances: state.instanceCount > 1,
        };
        state.revision++;
      }
      return {
        revision: state.revision,
        configuration: {
          ...state.configuration,
          instances:
            state.instanceCount > 1 || (state.instanceCount === 1 && state.configuration.instances),
        },
        defaults: { ...CHAT_FILTER_DEFAULTS, instances: state.instanceCount > 1 },
        instanceFilterPolicy: {
          required: state.instanceCount > 1,
          locked: state.instanceCount !== 1,
        },
      };
    },
  );
});
afterEach(async () => {
  if (root) await React.act(async () => root.unmount());
  client?.clear();
  host?.remove();
});
async function render() {
  host = document.createElement("div");
  document.body.append(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  root = createRoot(host);
  await React.act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <ChatFilterSettingsPage />
      </QueryClientProvider>,
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  await React.act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}
const button = (name: string) =>
  [...host.querySelectorAll("button")].find((button) => button.textContent === name)!;
it("only reads on open, then saves a changed filter with its revision", async () => {
  await render();
  expect(state.api.mock.calls.every(([, options]) => options?.method !== "PATCH")).toBe(true);
  await React.act(async () =>
    host
      .querySelector<HTMLButtonElement>('[role=switch][aria-label="Cliente do Contato"]')!
      .click(),
  );
  await React.act(async () => button("Salvar alterações").click());
  const request = state.api.mock.calls.find(([, options]) => options?.method === "PATCH")!;
  expect(JSON.parse(request[1].body)).toEqual({
    expectedRevision: 3,
    configuration: { ...CHAT_FILTER_DEFAULTS, instances: true, customers: true, contactFields: [] },
  });
  expect(state.configuration.customers).toBe(true);
});
it("restores and persists defaults immediately without a second save", async () => {
  state.configuration = { ...CHAT_FILTER_DEFAULTS, search: false };
  await render();
  await React.act(async () => button("Restaurar padrão").click());
  expect(state.configuration.search).toBe(true);
  expect(button("Salvar alterações").disabled).toBe(true);
  expect(
    JSON.parse(state.api.mock.calls.find(([, options]) => options?.method === "PATCH")![1].body),
  ).toEqual({
    configuration: { ...CHAT_FILTER_DEFAULTS, instances: true, contactFields: [] },
    expectedRevision: 3,
  });
  expect(state.configuration.search).toBe(true);
});
it("keeps the draft and reports a conflicting revision without overwriting shared settings", async () => {
  await render();
  await React.act(async () =>
    host
      .querySelector<HTMLButtonElement>('[role=switch][aria-label="Cliente do Contato"]')!
      .click(),
  );
  state.revision = 4;
  await React.act(async () => button("Salvar alterações").click());
  expect(host.querySelector("[role=alert]")?.textContent).toContain("Configuração alterada");
  expect(state.configuration.customers).toBe(false);
});
it("does not request configuration without its permission", async () => {
  state.permissions = [];
  await render();
  expect(state.api).not.toHaveBeenCalled();
  expect(host.textContent).toContain("não permite");
});
it("does not request configuration for a disabled Chat module", async () => {
  state.chat = false;
  await render();
  expect(state.api).not.toHaveBeenCalled();
  expect(host.textContent).toContain("não está disponível");
});

it("keeps all filters in one stable list and enables save only for a real change", async () => {
  await render();
  expect(host.querySelector('[aria-label="Escolhidos"]')).toBeNull();
  expect(host.querySelector('[aria-label="Demais campos"]')).toBeNull();
  expect(button("Recarregar")).toBeUndefined();
  expect(button("Salvar alterações").disabled).toBe(true);
  await React.act(async () => button("Restaurar padrão").click());
  expect(button("Salvar alterações").disabled).toBe(true);
  const list = host.querySelector('[aria-label="Filtros disponíveis"]')!;
  const labels = () =>
    [...list.querySelectorAll("[role=switch]")].map((item) => item.getAttribute("aria-label"));
  const before = labels();
  await React.act(async () =>
    host.querySelector<HTMLButtonElement>('[role=switch][aria-label="Região"]')!.click(),
  );
  expect(labels()).toEqual(before);
  expect(button("Salvar alterações").disabled).toBe(false);
  await React.act(async () =>
    host.querySelector<HTMLButtonElement>('[role=switch][aria-label="Região"]')!.click(),
  );
  expect(button("Salvar alterações").disabled).toBe(true);
});

it("keeps fixed controls out of configuration and preserves an already enabled customer filter", async () => {
  state.configuration = { ...CHAT_FILTER_DEFAULTS, customers: true };
  await render();
  for (const label of ["Busca", "Privado", "Grupos", "Não lidas"])
    expect(host.querySelector(`[role=switch][aria-label="${label}"]`)).toBeNull();
  expect(
    host
      .querySelector('[role=switch][aria-label="Cliente do Contato"]')
      ?.getAttribute("aria-checked"),
  ).toBe("true");
  expect(state.api.mock.calls.some(([, options]) => options?.method === "PATCH")).toBe(false);
  await React.act(async () => button("Restaurar padrão").click());
  expect(
    host
      .querySelector('[role=switch][aria-label="Cliente do Contato"]')
      ?.getAttribute("aria-checked"),
  ).toBe("false");
  expect(state.configuration.customers).toBe(false);
});

it.each([0, 1, 2])(
  "places and locks the instance field according to %s registered instances",
  async (count) => {
    state.instanceCount = count;
    state.configuration.instances = count > 1;
    await render();
    const group = host.querySelector('[aria-label="Filtros disponíveis"]')!;
    const toggle = group.querySelector<HTMLButtonElement>('[role=switch][aria-label="Instância"]')!;
    expect(toggle).not.toBeNull();
    expect(toggle.disabled).toBe(count !== 1);
    expect(toggle.getAttribute("aria-checked")).toBe(String(count > 1));
    expect(state.api.mock.calls.some(([, options]) => options?.method === "PATCH")).toBe(false);
  },
);

it("allows choosing and saving the optional instance filter with one registered instance", async () => {
  state.instanceCount = 1;
  state.configuration.instances = false;
  await render();
  const toggle = () =>
    host.querySelector<HTMLButtonElement>('[role=switch][aria-label="Instância"]')!;
  expect(toggle().disabled).toBe(false);
  await React.act(async () => toggle().click());
  expect(host.querySelector('[aria-label="Filtros disponíveis"]')?.textContent).toContain(
    "Instância",
  );
  await React.act(async () => button("Salvar alterações").click());
  expect(state.configuration.instances).toBe(true);
  expect(toggle().getAttribute("aria-checked")).toBe("true");
  await React.act(async () => button("Restaurar padrão").click());
  expect(toggle().getAttribute("aria-checked")).toBe("false");
  await React.act(async () => button("Salvar alterações").click());
  expect(state.configuration.instances).toBe(false);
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
