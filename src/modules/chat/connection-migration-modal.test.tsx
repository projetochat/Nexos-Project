// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { ConnectionMigrationModal } from "./connection-migration-modal";
const api = vi.hoisted(() => ({ previewMigration: vi.fn(), migrate: vi.fn() }));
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
it("loads counts automatically and puts optional deletion after counts without typed confirmation", async () => {
  api.previewMigration.mockResolvedValue({
    token: "review-token",
    counts: {
      contacts: 7,
      ongoingConversations: 5,
      closedConversations: 9,
      tasks: 4,
      campaigns: 2,
      accessProfiles: 3,
    },
    blockedReasons: [],
  });
  api.migrate.mockResolvedValue({ sourceDeleted: true });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const source = { id: "a", name: "Origem", providerType: "whatsapp" },
    target = { id: "b", name: "Destino", providerType: "whatsapp", status: "connected" };
  await React.act(async () => {
    root.render(
      <ConnectionMigrationModal
        source={source as never}
        items={[source, target] as never}
        canDeleteSource
        onClose={() => {}}
        onMigrated={() => {}}
      />,
    );
  });
  expect(api.previewMigration).toHaveBeenCalledWith("a", "b");
  expect(api.migrate).not.toHaveBeenCalled();
  expect([...host.querySelectorAll("dt")].map((x) => x.textContent)).toEqual([
    "Contatos",
    "Conversas em andamento",
    "Histórico de conversas",
    "Agendamentos",
    "Campanhas",
    "Perfis de acesso",
    "Grupos",
    "Fluxos de Bot",
  ]);
  expect([...host.querySelectorAll("dd")].map((x) => x.textContent)).toEqual([
    "7",
    "5",
    "9",
    "4",
    "2",
    "3",
    "0",
    "0",
  ]);
  const counts = host.querySelector("dl")!,
    toggle = host.querySelector("[data-migration-delete-origin]")!;
  expect(counts.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(host.textContent).not.toContain("REMOVER");
  expect(host.textContent).not.toContain("Conferir");
  await React.act(async () => {
    (toggle.querySelector("input") as HTMLInputElement).click();
  });
  await React.act(async () => {
    [...host.querySelectorAll("button")]
      .find((b) => b.textContent === "Migrar e excluir origem")!
      .click();
  });
  expect(api.migrate).not.toHaveBeenCalled();
  expect(host.querySelector('[role="alertdialog"]')?.textContent).toContain("irreversível");
  await React.act(async () => {
    [...host.querySelectorAll("button")].find((b) => b.textContent === "Voltar")!.click();
  });
  expect(api.migrate).not.toHaveBeenCalled();
  await React.act(async () => {
    [...host.querySelectorAll("button")]
      .find((b) => b.textContent === "Migrar e excluir origem")!
      .click();
  });
  await React.act(async () => {
    [...host.querySelectorAll("button")]
      .find((b) => b.textContent === "Confirmar exclusão")!
      .click();
  });
  expect(api.migrate).toHaveBeenCalledWith("a", "review-token", { deleteSource: true });
});

it("closes the form while the confirmed migration/deletion continues in the background", async () => {
  let finish!: (value: unknown) => void;
  api.previewMigration.mockResolvedValue({ token: "token", counts: {}, blockedReasons: [] });
  api.migrate.mockImplementation(
    () =>
      new Promise((r) => {
        finish = r;
      }),
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const close = vi.fn(),
    done = vi.fn();
  const source = { id: "background-source", name: "Origem", providerType: "whatsapp" },
    target = { id: "target", providerType: "whatsapp", status: "connected" };
  await React.act(async () => {
    root.render(
      <ConnectionMigrationModal
        source={source as never}
        items={[source, target] as never}
        canDeleteSource
        onClose={close}
        onMigrated={done}
      />,
    );
  });
  await React.act(async () => {
    (host.querySelector("[data-migration-delete-origin] input") as HTMLInputElement).click();
  });
  await React.act(async () => {
    [...host.querySelectorAll("button")]
      .find((b) => b.textContent === "Migrar e excluir origem")!
      .click();
  });
  await React.act(async () => {
    [...host.querySelectorAll("button")]
      .find((b) => b.textContent === "Confirmar exclusão")!
      .click();
  });
  expect(close).toHaveBeenCalledOnce();
  expect(done).not.toHaveBeenCalled();
  await React.act(async () => finish({ sourceDeleted: true }));
  expect(done).toHaveBeenCalledOnce();
});
