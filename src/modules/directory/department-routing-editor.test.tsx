// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { DepartmentRoutingEditor } from "./department-routing-editor";
const api = vi.hoisted(() => ({ read: vi.fn(), save: vi.fn() }));
vi.mock("@/lib/trixus-api", () => ({
  organizationApi: { departmentRouting: api.read, updateDepartmentRouting: api.save },
}));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (selector: (state: { user: { empresaId: string } }) => unknown) =>
    selector({ user: { empresaId: "tenant-a" } }),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
it("delegates pending distribution to the modal footer without a separate Save button", async () => {
  const data = { mode: "free", onlineOnly: false, participantIds: [], version: 2, members: [] };
  api.read.mockResolvedValue(data);
  api.save.mockResolvedValue({ ...data, mode: "manual", version: 3 });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let save: (() => Promise<void>) | null = null;
  const register = (fn: typeof save) => {
    save = fn;
  };
  try {
    await React.act(async () => {
      root.render(
        <QueryClientProvider
          client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          <DepartmentRoutingEditor departmentId="department-a" onSaveReady={register} />
        </QueryClientProvider>,
      );
      await new Promise((r) => setTimeout(r, 15));
    });
    await React.act(async () => {
      await new Promise((r) => setTimeout(r, 15));
    });
    expect(
      [...host.querySelectorAll("button")].some((b) => b.textContent === "Salvar distribuição"),
    ).toBe(false);
    const manual = [...host.querySelectorAll<HTMLLabelElement>("label")]
      .find((b) => b.textContent?.includes("Manual / Fila"))!
      .querySelector<HTMLInputElement>('input[type="radio"]')!;
    await React.act(async () => manual.click());
    expect(api.save).not.toHaveBeenCalled();
    await React.act(async () => {
      await save!();
    });
    expect(api.save).toHaveBeenCalledExactlyOnceWith("department-a", {
      mode: "manual",
      onlineOnly: false,
      participantIds: [],
      version: 2,
    });
  } finally {
    await React.act(async () => root.unmount());
    host.remove();
  }
});
