// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { ConnectionMigrationModal } from "./connection-migration-modal";
const api = vi.hoisted(() => ({
  removalSummary: vi.fn(),
  startRemoval: vi.fn(),
  removalProgress: vi.fn(),
  pendingRemoval: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/lib/trixus-api", () => ({ connectionsApi: api }));
vi.mock("@/lib/unified-session-runtime", () => ({
  captureUnifiedSessionRequestGuard: () => () => {},
}));
vi.mock("@/components/trixus-library", () => ({
  ConfirmDialog: ({
    open,
    description,
    onConfirm,
    onClose,
  }: {
    open: boolean;
    description: React.ReactNode;
    onConfirm: () => void;
    onClose: () => void;
  }) =>
    open ? (
      <div role="alertdialog">
        {description}
        <button onClick={onClose}>Voltar</button>
        <button onClick={onConfirm}>Confirmar exclusão</button>
      </div>
    ) : null,
  Modal: ({ children, footer }: { children?: React.ReactNode; footer?: React.ReactNode }) => (
    <div>
      {children}
      <footer>{footer}</footer>
    </div>
  ),
  Field: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  Select: (p: React.SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} />,
  Button: ({
    variant,
    ...p
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string }) => <button {...p} />,
}));
vi.mock("@/components/ui/switch", () => ({
  Switch: ({
    checked,
    onCheckedChange,
    ...p
  }: Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> & {
    onCheckedChange: (value: boolean) => void;
  }) => (
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onCheckedChange(e.target.checked)}
      {...p}
    />
  ),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: ReturnType<typeof createRoot>, host: HTMLDivElement;
afterEach(async () => {
  await React.act(async () => root?.unmount());
  host?.remove();
  vi.clearAllMocks();
});
it("requires explicit confirmation and keeps progress open until the server confirms completion", async () => {
  api.removalSummary.mockResolvedValue({ counts: { contacts: 7, ongoingConversations: 5 } });
  api.startRemoval.mockResolvedValue({ id: "operation" });
  api.removalProgress.mockResolvedValue({
    status: "running",
    percent: 65,
    phase: "Conferindo vínculos restantes",
    error: null,
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const onMigrated = vi.fn();
  await React.act(async () => {
    root.render(
      <ConnectionMigrationModal
        source={{ id: "a", name: "Origem", providerType: "evolution" } as never}
        items={[]}
        canMigrate
        onClose={() => {}}
        onMigrated={onMigrated}
      />,
    );
  });
  expect(host.textContent).toContain("Histórico de Registros");
  expect(api.startRemoval).not.toHaveBeenCalled();
  await React.act(async () => {
    [...host.querySelectorAll("button")]
      .find((item) => item.textContent === "Excluir instância")!
      .click();
  });
  expect(host.querySelector('[role="alertdialog"]')?.textContent).toContain("irreversível");
  expect(api.startRemoval).not.toHaveBeenCalled();
  await React.act(async () => {
    [...host.querySelectorAll("button")]
      .find((item) => item.textContent === "Confirmar exclusão")!
      .click();
  });
  expect(api.startRemoval).toHaveBeenCalledWith("a", expect.any(String), undefined);
  expect(host.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("65");
  expect(host.textContent).toContain("65 de 100%");
  expect(onMigrated).not.toHaveBeenCalled();
  expect([...host.querySelectorAll("button")].some((item) => item.textContent === "Cancelar")).toBe(
    false,
  );
});
it("shows the required destination only after opting into migration and clears it when disabled", async () => {
  api.removalSummary.mockResolvedValue({ counts: { contacts: 0 } });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await React.act(async () =>
    root.render(
      <ConnectionMigrationModal
        source={{ id: "a", name: "Origem", providerType: "evolution" } as never}
        items={[
          { id: "b", name: "Destino", providerType: "evolution", status: "connected" } as never,
        ]}
        canMigrate
        onClose={() => {}}
        onMigrated={() => {}}
      />,
    ),
  );
  expect(host.querySelector("select")).toBeNull();
  const toggle = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  const remove = () =>
    [...host.querySelectorAll("button")].find((b) => b.textContent === "Excluir instância")!;
  await React.act(async () => toggle.click());
  const select = host.querySelector("select")!;
  expect(select.required).toBe(true);
  expect(
    select.compareDocumentPosition(host.querySelector("h3")!) & Node.DOCUMENT_POSITION_PRECEDING,
  ).toBeTruthy();
  expect(remove().disabled).toBe(true);
  await React.act(async () => {
    select.value = "b";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(remove().disabled).toBe(false);
  await React.act(async () => toggle.click());
  expect(host.querySelector("select")).toBeNull();
  await React.act(async () => toggle.click());
  expect(host.querySelector("select")!.value).toBe("");
  expect(api.startRemoval).not.toHaveBeenCalled();
});
