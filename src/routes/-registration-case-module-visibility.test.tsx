// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ tickets: false, pending: false, error: false, write: vi.fn() }));
vi.mock("@/hooks/use-tenant-entitlements", async (original) => ({
  ...(await original<typeof import("@/hooks/use-tenant-entitlements")>()),
  useTenantEntitlements: () => ({
    data: { features: { chat: true, tickets: state.tickets } },
    isPending: state.pending,
    isError: state.error,
  }),
}));
vi.mock("@/lib/trixus-api", () => ({
  organizationApi: {
    registrationCaseSettings: async () => ({ values: {}, counts: {} }),
    updateRegistrationCase: state.write,
  },
}));
vi.mock("@/components/trixus-library", () => ({
  Card: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  ConfirmDialog: () => null,
}));
import { RegistrationCasePage } from "./configuracoes.padrao-cadastros";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let host: HTMLDivElement, root: ReturnType<typeof createRoot>, client: QueryClient;
afterEach(async () => {
  await React.act(async () => root.unmount());
  client.clear();
  host.remove();
  expect(state.write).not.toHaveBeenCalled();
});
it.each([
  { tickets: false, pending: false, error: false, visible: false },
  { tickets: true, pending: false, error: false, visible: true },
  { tickets: true, pending: true, error: false, visible: false },
  { tickets: true, pending: false, error: true, visible: false },
])("shows ticket title only with a resolved licensed module: %j", async (scenario) => {
  Object.assign(state, scenario);
  state.write.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  root = createRoot(host);
  await React.act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <RegistrationCasePage />
      </QueryClientProvider>,
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  await React.act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(!!host.querySelector('[aria-label="Gravar Título de Chamados em maiúsculas"]')).toBe(
    scenario.visible,
  );
  expect(host.textContent).not.toContain("Automações");
  expect(host.textContent).toContain("Contatos");
});
