// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, it, expect, vi } from "vitest";
const mocked = vi.hoisted(() => ({ prepare: vi.fn(), apply: vi.fn() }));
vi.mock("@/lib/general-settings-restore", async () => {
  const actual = await vi.importActual<typeof import("@/lib/general-settings-restore")>(
    "@/lib/general-settings-restore",
  );
  return {
    ...actual,
    preflightGeneralSettingsRestore: mocked.prepare,
    applyGeneralSettingsRestore: mocked.apply,
  };
});
import { GeneralSettingsRestore } from "./general-settings-restore";
import { GeneralRestoreFailure } from "@/lib/general-settings-restore";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: ReturnType<typeof createRoot> | undefined, client: QueryClient;
const user = {
  id: "user-a",
  empresaId: "tenant-a",
  roleKey: "tenant_admin",
  permissions: ["settings.manage"],
};
const modules = { chat: false, tickets: false, subscriptions: false, telemetry: false };
const plan = {
  identity: { id: "user-a", tenantId: "tenant-a" },
  steps: [
    { id: "menu", label: "Menu compartilhado", consequence: "Restaura os agrupadores padrão." },
    {
      id: "case:contacts",
      label: "Padrão de Cadastros: Contatos",
      consequence: "Nenhum texto existente será alterado.",
    },
  ],
};
async function render() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await React.act(() =>
    root!.render(
      <QueryClientProvider client={client}>
        <GeneralSettingsRestore user={user} modules={modules} />
      </QueryClientProvider>,
    ),
  );
}
const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (item) => item.textContent?.trim() === name,
  )!;
afterEach(() => {
  React.act(() => root?.unmount());
  client?.clear();
  document.body.innerHTML = "";
  vi.clearAllMocks();
});
it("reads first and requires checkbox plus explicit confirmation before writes", async () => {
  mocked.prepare.mockResolvedValue(plan);
  mocked.apply.mockResolvedValue({ completed: ["menu", "case:contacts"], pending: [] });
  await render();
  expect(mocked.prepare).not.toHaveBeenCalled();
  expect(mocked.apply).not.toHaveBeenCalled();
  await React.act(async () => button("Restaurar Configuração Geral").click());
  expect(mocked.prepare).toHaveBeenCalledWith(user, modules);
  expect(mocked.apply).not.toHaveBeenCalled();
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Menu compartilhado");
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Números".toLowerCase());
  expect(button("Confirmar restauração").disabled).toBe(true);
  await React.act(() =>
    document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click(),
  );
  expect(mocked.apply).not.toHaveBeenCalled();
  await React.act(async () => button("Confirmar restauração").click());
  expect(mocked.apply).toHaveBeenCalledExactlyOnceWith(plan, {
    confirmed: true,
    acknowledged: true,
  });
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(button("OK")).toBeUndefined();
  expect(button("Confirmar restauração")).toBeUndefined();
});
it("cancel does not execute the read-only plan", async () => {
  mocked.prepare.mockResolvedValue(plan);
  await render();
  await React.act(async () => button("Restaurar Configuração Geral").click());
  await React.act(() => button("Cancelar").click());
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(mocked.apply).not.toHaveBeenCalled();
});
it("reports partial completion without offering an automatic retry", async () => {
  mocked.prepare.mockResolvedValue(plan);
  mocked.apply.mockRejectedValue(
    new GeneralRestoreFailure({
      completed: ["menu"],
      uncertain: "case:contacts",
      pending: [],
      message: "Falha de gravação",
    }),
  );
  await render();
  await React.act(async () => button("Restaurar Configuração Geral").click());
  await React.act(() =>
    document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click(),
  );
  await React.act(async () => button("Confirmar restauração").click());
  expect(document.querySelector('[role="status"]')?.textContent).toContain(
    "Restauração interrompida",
  );
  expect(document.querySelector('[role="status"]')?.textContent).toContain(
    "Resultado não confirmado",
  );
  expect(button("Confirmar restauração")).toBeUndefined();
  expect(mocked.apply).toHaveBeenCalledTimes(1);
});
it("keeps confirmation visible and prevents writes when preflight fails", async () => {
  mocked.prepare.mockRejectedValue(new Error("Revisão indisponível. Nada foi alterado."));
  await render();
  await React.act(async () => button("Restaurar Configuração Geral").click());
  expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  expect(button("Confirmar restauração").disabled).toBe(true);
  expect(document.querySelector('[role="alert"]')).toBeNull();
  expect(mocked.apply).not.toHaveBeenCalled();
});
