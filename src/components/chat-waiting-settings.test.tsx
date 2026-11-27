// @vitest-environment jsdom
import * as React from "react";
import { it, expect, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  user: { id: "u", empresaId: "a", permissions: ["chat.configure"] },
}));
vi.mock("@/lib/trixus-api", () => ({ apiRequest: mocks.request }));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (selector: TestSessionSelector) => selector({ user: mocks.user }),
  captureUnifiedSessionRequestGuard: () => () => {},
}));
vi.mock("@/lib/queue-prefs", () => ({
  useQueuePrefs: () => [
    { id: "ativas", label: "Ativas" },
    { id: "standby", label: "Stand By" },
    { id: "fila", label: "Fila" },
    { id: "leads", label: "Leads" },
  ],
}));
import { ChatWaitingSettingsPage } from "./chat-waiting-settings";
it("clears the local draft, keeps the panel open, and never saves automatically", async () => {
  const saved = {
    revision: 1,
    configuration: {
      enabled: false,
      popupIntervalMinutes: null,
      queues: Object.fromEntries(
        ["ativas", "standby", "fila", "leads"].map((id) => [
          id,
          { enabled: false, agentMinutes: null, supervisionMinutes: null },
        ]),
      ),
    },
  };
  mocks.request.mockResolvedValue(saved);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  await React.act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <ChatWaitingSettingsPage />
      </QueryClientProvider>,
    );
  });
  await React.act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  const toggle = (name: string) =>
    host.querySelector<HTMLButtonElement>(`[role="switch"][aria-label="${name}"]`)!;
  await React.act(async () => toggle("Ativar Clientes em Espera").click());
  await React.act(async () => toggle("Monitorar ativas").click());
  const fields = host.querySelectorAll<HTMLInputElement>("input[type=number]");
  await React.act(async () => {
    for (const [index, value] of ["30", "5", "10"].entries()) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        fields[index],
        value,
      );
      fields[index].dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  await React.act(async () =>
    [...host.querySelectorAll("button")].find((b) => b.textContent === "Restaurar padrão")!.click(),
  );
  expect(toggle("Ativar Clientes em Espera").getAttribute("aria-checked")).toBe("true");
  const restoredFields = host.querySelectorAll<HTMLInputElement>("input[type=number]");
  expect(restoredFields.length).toBe(9);
  for (const field of restoredFields) expect(field.value).toBe("");
  for (const field of [...restoredFields].slice(1)) expect(field.disabled).toBe(true);
  for (const item of [...host.querySelectorAll("[role=switch]")].slice(1))
    expect(item.getAttribute("aria-checked")).toBe("false");
  expect(mocks.request.mock.calls.some(([, options]) => options?.method === "PATCH")).toBe(false);
  expect(
    [...host.querySelectorAll("button")].find((b) => b.textContent === "Salvar alterações")
      ?.disabled,
  ).toBe(false);
  await React.act(async () => root.unmount());
  host.remove();
  client.clear();
});
it("keeps the main toggle off when restore is clicked while disabled", async () => {
  mocks.request.mockClear();
  mocks.request.mockResolvedValue({
    revision: 0,
    configuration: {
      enabled: false,
      popupIntervalMinutes: 30,
      queues: Object.fromEntries(
        ["ativas", "standby", "fila", "leads"].map((id) => [
          id,
          { enabled: false, agentMinutes: null, supervisionMinutes: null },
        ]),
      ),
    },
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await React.act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <ChatWaitingSettingsPage />
      </QueryClientProvider>,
    ),
  );
  await React.act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  await React.act(async () =>
    [...host.querySelectorAll("button")].find((b) => b.textContent === "Restaurar padrão")!.click(),
  );
  expect(
    host.querySelector('[aria-label="Ativar Clientes em Espera"]')?.getAttribute("aria-checked"),
  ).toBe("false");
  expect(host.querySelectorAll("input").length).toBe(0);
  expect(mocks.request.mock.calls.some(([, options]) => options?.method === "PATCH")).toBe(false);
  await React.act(async () => root.unmount());
  host.remove();
  client.clear();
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
