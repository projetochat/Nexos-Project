// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  actor: "actor-a",
  api: {
    capabilities: vi.fn(),
    detail: vi.fn(),
    policy: vi.fn(),
    importLegacy: vi.fn(),
    transition: vi.fn(),
    create: vi.fn(),
  },
}));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (select: TestSessionSelector) =>
    select({ user: { id: state.actor, empresaId: "root" } }),
  captureUnifiedSessionRequestGuard: () => () => {},
}));
vi.mock("@tanstack/react-router", () => ({
  Navigate: ({ to }: { to: string }) => <a href={to}>Tenants</a>,
}));
vi.mock("./api", async (original) => ({
  ...(await original<typeof import("./api")>()),
  controlApi: state.api,
}));
import { TenantPolicyManager } from "./tenant-policy-manager";
import { ControlPage } from "./page";
import { CONTROL_FEATURES, CONTROL_LIMITS } from "./api";
const policy = {
  revision: 7,
  mode: "legacy",
  composition: null,
  features: Object.fromEntries(CONTROL_FEATURES.map((key) => [key, true])),
  limits: Object.fromEntries(CONTROL_LIMITS.map((key) => [key, 20])),
};
const row = {
  id: "tenant-a",
  name: "Synthetic A",
  slug: "synthetic-a",
  status: "ACTIVE",
  root: false,
  migrated: true,
  policy,
};
const permissions = [
  "platform.tenants.read",
  "platform.tenants.update",
  "platform.tenants.suspend",
  "platform.tenants.terminate",
];
let root: ReturnType<typeof createRoot> | undefined;
let client: QueryClient;
let host: HTMLDivElement;
const saved = vi.fn();
afterEach(async () => {
  if (root) await React.act(() => root!.unmount());
  root = undefined;
  client?.clear();
  host?.remove();
  vi.resetAllMocks();
  state.actor = "actor-a";
  vi.unstubAllGlobals();
});
async function settle() {
  await React.act(async () => {
    await new Promise((r) => setTimeout(r, 15));
  });
}
async function view(
  options: {
    row?: Omit<typeof row, "policy"> & { policy: typeof policy | null };
    permissions?: string[];
    enabled?: boolean;
    error?: boolean;
  } = {},
) {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  state.api.capabilities.mockResolvedValue({
    permissions: options.permissions ?? permissions,
    mutationsEnabled: options.enabled ?? true,
  });
  if (options.error) state.api.detail.mockRejectedValue(new Error("unavailable"));
  else state.api.detail.mockResolvedValue(options.row ?? row);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  async function render() {
    await React.act(() =>
      root!.render(
        <QueryClientProvider client={client}>
          <TenantPolicyManager tenantId="tenant-a" onClose={() => {}} onSaved={saved} />
        </QueryClientProvider>,
      ),
    );
    await settle();
  }
  await render();
  await settle();
  return { render };
}
function button(text: string) {
  return [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.textContent?.trim() === text,
  )!;
}
async function fill(label: string, value: string) {
  const el = [...document.querySelectorAll("label")]
    .find((l) => l.textContent?.startsWith(label))!
    .querySelector<HTMLInputElement | HTMLTextAreaElement>("input,textarea")!;
  await React.act(() => {
    Object.getOwnPropertyDescriptor(
      el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype,
      "value",
    )!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
it.each(["readonly", "disabled"])(
  "preserva consulta de todos módulos e limites sem edição em %s",
  async (condition) => {
    await view({
      permissions: condition === "readonly" ? ["platform.tenants.read"] : permissions,
      enabled: condition !== "disabled",
    });
    expect(document.body.textContent).toContain("Synthetic A");
    expect(document.querySelectorAll('[role="switch"]')).toHaveLength(CONTROL_FEATURES.length - 1);
    expect(
      [...document.querySelectorAll<HTMLButtonElement>('[role="switch"]')].every((el) =>
        el.matches(":disabled"),
      ),
    ).toBe(true);
    expect(document.querySelector('[role="switch"][aria-label="Campanhas do Chat"]')).toBeNull();
    expect(button("Salvar configuração")).toBeUndefined();
    expect(button("Suspender")).toBeUndefined();
    expect(button("Criar empresa")).toBeUndefined();
  },
);
it("mantém raiz protegida e todos seus módulos", async () => {
  await view({ row: { ...row, root: true } });
  expect(button("Suspender")).toBeUndefined();
  expect(
    [...document.querySelectorAll<HTMLButtonElement>('[role="switch"]')].every(
      (el) => el.disabled && el.getAttribute("aria-checked") === "true",
    ),
  ).toBe(true);
});
it("salva política com revisão e composição existentes", async () => {
  await view();
  await fill("Motivo", "Configuração aprovada");
  await React.act(() =>
    document
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  await settle();
  expect(state.api.policy).toHaveBeenCalledWith(
    "tenant-a",
    expect.objectContaining({
      expectedRevision: 7,
      mode: "legacy",
      composition: null,
      features: policy.features,
      limits: policy.limits,
      reason: "Configuração aprovada",
    }),
  );
  expect(saved).toHaveBeenCalledOnce();
  expect(state.api.create).not.toHaveBeenCalled();
});
it("mantém edição aberta e informa conflito sem sobrescrever revisão", async () => {
  await view();
  state.api.policy.mockRejectedValue(new Error("Revisão alterada por outra pessoa"));
  await fill("Motivo", "Configuração aprovada");
  await React.act(() =>
    document
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  await settle();
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("Revisão alterada");
  expect(saved).not.toHaveBeenCalled();
});
it("exige motivo e identificador para suspender preservando expectedStatus", async () => {
  await view();
  await React.act(() => button("Suspender").click());
  expect(button("Confirmar").disabled).toBe(true);
  await fill("Motivo", "Suspensão solicitada");
  await fill("Digite synthetic-a", "synthetic-a");
  await React.act(() => button("Confirmar").click());
  await settle();
  expect(state.api.transition).toHaveBeenCalledWith("tenant-a", "suspend", {
    expectedStatus: "ACTIVE",
    confirmSlug: "synthetic-a",
    reason: "Suspensão solicitada",
  });
  expect(saved).toHaveBeenCalledOnce();
});
it("preserva reativação e encerramento somente para tenant suspensa não raiz", async () => {
  await view({ row: { ...row, status: "SUSPENDED" } });
  expect(button("Reativar")).toBeDefined();
  expect(button("Encerrar")).toBeDefined();
  expect(button("Suspender")).toBeUndefined();
});
it("não apresenta política quando consulta falha", async () => {
  await view({ error: true });
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("Não foi possível");
  expect(document.querySelector("form")).toBeNull();
  expect(state.api.policy).not.toHaveBeenCalled();
});
it("não mantém política do ator anterior durante mudança de contexto", async () => {
  const { render } = await view();
  expect(document.body.textContent).toContain("Synthetic A");
  state.actor = "actor-b";
  state.api.detail.mockImplementation(() => new Promise(() => {}));
  state.api.capabilities.mockImplementation(() => new Promise(() => {}));
  await render();
  expect(document.body.textContent).not.toContain("Synthetic A");
});
it("endereço/componente antigo conduz a Tenants e não cria outra empresa", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await React.act(() => root!.render(<ControlPage />));
  expect(host.querySelector("a")?.getAttribute("href")).toBe("/assinaturas/tenants");
  expect(state.api.create).not.toHaveBeenCalled();
});
it("importa direitos legados apenas após confirmação explícita e preserva a política resultante", async () => {
  await view({ row: { ...row, migrated: false, policy: null } });
  expect(state.api.importLegacy).not.toHaveBeenCalled();
  const control = document.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  expect(button("Importar direitos atuais").disabled).toBe(true);
  state.api.detail.mockResolvedValue(row);
  await React.act(() => control.click());
  await React.act(() => button("Importar direitos atuais").click());
  await settle();
  expect(state.api.importLegacy).toHaveBeenCalledWith("tenant-a");
  expect(document.querySelector("form")).not.toBeNull();
  expect(saved).not.toHaveBeenCalled();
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
