// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, vi } from "vitest";
vi.mock("@/components/app-shell", () => ({ AppShell: () => null, PageContainer: () => null }));
vi.mock("@/hooks/use-tenant-entitlements", () => ({
  useTenantEntitlements: () => ({ data: { features: { chat: true } } }),
}));
vi.mock("@/components/trixus-library", async (original) => ({
  ...(await original<typeof import("@/components/trixus-library")>()),
  Modal: ({ children, footer }: { children: React.ReactNode; footer: React.ReactNode }) => (
    <div>
      {children}
      {footer}
    </div>
  ),
}));
import { DepartamentoForm } from "./departments";
async function mount() {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const save = vi.fn();
  await act(async () =>
    root.render(
      <DepartamentoForm
        open
        onClose={() => {}}
        onSubmit={save}
        departments={[]}
        connections={[]}
      />,
    ),
  );
  const input = host.querySelector<HTMLInputElement>("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      input,
      "Novo setor",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  return { host, root, save };
}
describe("new department distribution", () => {
  it("offers the same distribution choices and submits them with the department", async () => {
    const f = await mount();
    try {
      const tab = Array.from(f.host.querySelectorAll<HTMLButtonElement>('button[role="tab"]')).find(
        (b) => b.textContent === "Distribuição",
      )!;
      await act(async () => tab.click());
      expect(tab.getAttribute("aria-selected")).toBe("true");
      const choices = f.host.querySelectorAll<HTMLButtonElement>('button[role="radio"]');
      expect(choices).toHaveLength(4);
      await act(async () => choices[1].click());
      expect(choices[1].getAttribute("aria-checked")).toBe("true");
      const online = Array.from(f.host.querySelectorAll("label"))
        .find((label) => label.textContent?.includes("Apenas atendentes online"))!
        .querySelector<HTMLButtonElement>('button[role="switch"]')!;
      await act(async () => online.click());
      const save = Array.from(f.host.querySelectorAll<HTMLButtonElement>("button")).find(
        (b) => b.textContent === "Salvar",
      )!;
      expect(save).toBeDefined();
      await act(async () => save.click());
      expect(f.save).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Novo setor",
          routing: { mode: "sequential", onlineOnly: true, participantIds: [], version: 0 },
        }),
      );
    } finally {
      await act(async () => f.root.unmount());
      f.host.remove();
    }
  });
  it("preserves creation without a distribution override when no rule was edited", async () => {
    const f = await mount();
    try {
      const save = Array.from(f.host.querySelectorAll<HTMLButtonElement>("button")).find(
        (b) => b.textContent === "Salvar",
      )!;
      await act(async () => save.click());
      expect(f.save).toHaveBeenCalledOnce();
      expect(f.save.mock.calls[0][0]).not.toHaveProperty("routing");
    } finally {
      await act(async () => f.root.unmount());
      f.host.remove();
    }
  });
});
