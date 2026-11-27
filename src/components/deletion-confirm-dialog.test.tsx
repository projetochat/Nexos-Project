// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DeletionConfirmDialog, type DeletionImpactPreview } from "./deletion-confirm-dialog";

const baseImpact: DeletionImpactPreview = {
  snapshotToken: "revision-1",
  title: "Excluir registro?",
  prompt: "Confira o impacto calculado pelo serviço responsável.",
  record: {
    name: "Registro retornado pelo backend",
    identifiers: [
      { label: "Código", value: "REG-42" },
      { label: "Origem", value: "Contrato de teste" },
    ],
  },
  dependencies: [
    {
      id: "contacts",
      label: "Contatos vinculados",
      count: 7,
      operation: "unlink",
      operationLabel: "Os vínculos serão removidos; os contatos serão preservados.",
      items: [
        { id: "contact-1", label: "Contato um" },
        { id: "contact-2", label: "Contato dois", description: "Identificação C-2" },
      ],
      hasMore: true,
    },
    {
      id: "queues",
      label: "Filas relacionadas",
      count: 2,
      operation: "reassign",
      operationLabel: "Serão reassociadas conforme a regra do domínio.",
    },
    {
      id: "history",
      label: "Históricos relacionados",
      count: 4,
      operation: "delete",
      operationLabel: "Serão excluídos com o registro.",
    },
  ],
  consequences: [
    { id: "audit", text: "Esta consequência foi fornecida pelo backend.", irreversible: true },
  ],
  confirmation: { level: "standard", confirmLabel: "Excluir" },
};

describe("DeletionConfirmDialog", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await React.act(() => root.unmount());
    host.remove();
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  async function renderDialog(
    impact: DeletionImpactPreview = baseImpact,
    options: {
      loadImpact?: (signal: AbortSignal) => Promise<DeletionImpactPreview>;
      onConfirm?: () => Promise<{ status: "deleted" }>;
      onOpenChange?: (open: boolean) => void;
      showRecordDetails?: boolean;
      deferInitialOpen?: boolean;
      dependencyOrder?: readonly string[];
    } = {},
  ) {
    const loadImpact = options.loadImpact ?? vi.fn().mockResolvedValue(impact);
    const onConfirm =
      options.onConfirm ?? vi.fn().mockResolvedValue({ status: "deleted" as const });
    const onOpenChange = options.onOpenChange ?? vi.fn();
    await React.act(() =>
      root.render(
        <DeletionConfirmDialog
          open
          resourceKey="test:record-42"
          showRecordDetails={options.showRecordDetails}
          deferInitialOpen={options.deferInitialOpen}
          dependencyOrder={options.dependencyOrder}
          onOpenChange={onOpenChange}
          loadImpact={loadImpact}
          onConfirm={onConfirm}
        />,
      ),
    );
    await React.act(async () => Promise.resolve());
    return { loadImpact, onConfirm, onOpenChange };
  }

  it("opens only the complete confirmation when initial impact is deferred", async () => {
    let finish!: (value: DeletionImpactPreview) => void;
    const loadImpact = vi.fn(
      () =>
        new Promise<DeletionImpactPreview>((resolve) => {
          finish = resolve;
        }),
    );
    const { onConfirm } = await renderDialog(baseImpact, { loadImpact, deferInitialOpen: true });
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(document.body.textContent).not.toContain("Confirmar exclusão");
    await React.act(() => finish(baseImpact));
    expect(document.querySelectorAll('[role="alertdialog"]')).toHaveLength(1);
    expect(document.body.textContent).toContain(baseImpact.title);
    expect(document.body.textContent).not.toContain("Carregando dependências");
    expect(loadImpact).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("removes the deferred dialog on cancel without flashing a generic closing confirmation", async () => {
    const loadImpact = vi.fn().mockResolvedValue(baseImpact);
    function Controlled() {
      const [open, setOpen] = React.useState(true);
      return (
        <DeletionConfirmDialog
          open={open}
          deferInitialOpen
          resourceKey="contact:test"
          onOpenChange={setOpen}
          loadImpact={loadImpact}
          onConfirm={vi.fn()}
        />
      );
    }
    await React.act(() => root.render(<Controlled />));
    await React.act(async () => Promise.resolve());
    expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
    await React.act(() =>
      [...document.querySelectorAll("button")]
        .find((button) => button.textContent === "Cancelar")!
        .click(),
    );
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(document.body.textContent).not.toContain("Confirmar exclusão");
  });

  it("keeps retry and cancellation available if deferred impact fails", async () => {
    await renderDialog(baseImpact, {
      deferInitialOpen: true,
      loadImpact: vi.fn().mockRejectedValue(new Error("offline")),
    });
    expect(document.querySelectorAll('[role="alertdialog"]')).toHaveLength(1);
    expect(document.body.textContent).toContain("Não foi possível carregar os dados");
    expect(document.body.textContent).toContain("Tentar novamente");
    expect(
      [...document.querySelectorAll("button")].find((button) => button.textContent === "Excluir")
        ?.disabled,
    ).toBe(true);
    expect(
      [...document.querySelectorAll("button")].find((button) => button.textContent === "Cancelar")
        ?.disabled,
    ).toBe(false);
  });

  it("uses the matching History and Chat module icons for contact dependencies", async () => {
    await renderDialog({
      ...baseImpact,
      dependencies: [
        { ...baseImpact.dependencies[0], id: "history", label: "Históricos de conversas" },
        { ...baseImpact.dependencies[1], id: "activeConversation", label: "Conversa ativa" },
      ],
    });
    const history = [...document.querySelectorAll("li")].find((row) =>
      row.textContent?.includes("Históricos de conversas"),
    )!;
    const chat = [...document.querySelectorAll("li")].find((row) =>
      row.textContent?.includes("Conversa ativa"),
    )!;
    expect(history.querySelector("svg.lucide-history")).not.toBeNull();
    expect(chat.querySelector("svg.lucide-messages-square")).not.toBeNull();
  });

  it("orders active conversations before history without changing backend dependencies or counts", async () => {
    const dependencies = [
      {
        ...baseImpact.dependencies[0],
        id: "conversation-history",
        label: "Históricos de conversas",
        count: 7,
      },
      {
        ...baseImpact.dependencies[1],
        id: "active-conversations",
        label: "Conversa ativa",
        count: 2,
      },
    ];
    await renderDialog(
      { ...baseImpact, dependencies },
      { dependencyOrder: ["active-conversations", "conversation-history"] },
    );
    const rows = [...document.querySelectorAll("li")].filter(
      (row) =>
        row.textContent?.includes("Conversa ativa") ||
        row.textContent?.includes("Históricos de conversas"),
    );
    expect(rows[0].textContent).toContain("Conversa ativa");
    expect(rows[0].textContent).toContain("2");
    expect(rows[1].textContent).toContain("Históricos de conversas");
    expect(rows[1].textContent).toContain("7");
    expect(dependencies.map((item) => item.id)).toEqual([
      "conversation-history",
      "active-conversations",
    ]);
  });

  it("closes after one confirmed deletion without rendering another warning", async () => {
    const loadImpact = vi.fn().mockResolvedValue(baseImpact);
    const onConfirm = vi.fn().mockResolvedValue({ status: "deleted" });
    function Controlled() {
      const [open, setOpen] = React.useState(true);
      return (
        <DeletionConfirmDialog
          open={open}
          resourceKey="contact:test"
          onOpenChange={setOpen}
          loadImpact={loadImpact}
          onConfirm={onConfirm}
        />
      );
    }
    await React.act(() => root.render(<Controlled />));
    await React.act(async () => Promise.resolve());
    await React.act(async () =>
      [...document.querySelectorAll("button")]
        .find((button) => button.textContent === "Excluir")!
        .click(),
    );
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(loadImpact).toHaveBeenCalledTimes(2);
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(document.body.textContent).not.toContain("Confirmar exclusão");
  });

  it("closes when the user clicks outside the warning modal", async () => {
    const onOpenChange = vi.fn();
    await renderDialog(baseImpact, { onOpenChange });

    const overlay = document.querySelector<HTMLElement>('[data-state="open"][aria-hidden="true"]')!;
    await React.act(() => {
      overlay.click();
    });

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("highlights the deleted record name inside the warning prompt", async () => {
    await renderDialog({
      ...baseImpact,
      prompt: `Deseja realmente excluir a etiqueta "${baseImpact.record.name}"?`,
    });

    const highlightedName = document.querySelector("strong");
    expect(highlightedName?.textContent).toBe(baseImpact.record.name);
  });

  it("can hide record identifiers while preserving impacts and consequences", async () => {
    await renderDialog(baseImpact, { showRecordDetails: false });

    expect(document.body.textContent).not.toContain("Nome:");
    expect(document.body.textContent).not.toContain("REG-42");
    expect(document.body.textContent).toContain("Contatos vinculados");
    expect(document.body.textContent).toContain("Esta consequência foi fornecida pelo backend.");
  });

  it("renders only the compact identity, impact counts and consequence summary", async () => {
    await renderDialog();

    expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
    expect(document.querySelector('[role="alertdialog"]')?.className).toContain("z-[300]");
    expect(document.querySelector('[data-state="open"][aria-hidden="true"]')?.className).toContain(
      "z-[290]",
    );
    expect(document.body.textContent).toContain("Registro retornado pelo backend");
    expect(document.body.textContent).toContain("REG-42");
    expect(document.body.textContent).toContain("Contatos vinculados");
    expect(document.body.textContent).toContain("Esta consequência foi fornecida pelo backend.");
    expect(document.body.textContent).not.toContain("Desvinculação:");
    expect(document.body.textContent).not.toContain("Reassociação:");
    expect(document.body.textContent).not.toContain("Exclusão:");
    expect(document.body.textContent).not.toContain("Contato um");
    expect(document.body.textContent).not.toContain("Ver registros");
    expect(document.body.textContent).not.toContain("Irreversível");
  });

  it("shows a backend blocker and never submits the deletion", async () => {
    const onConfirm = vi.fn().mockResolvedValue({ status: "deleted" as const });
    await renderDialog(
      {
        ...baseImpact,
        blockedReason: "Reatribua os atendentes antes de excluir este perfil.",
      },
      { onConfirm },
    );

    expect(document.body.textContent).toContain("Exclusão bloqueada");
    expect(document.body.textContent).toContain("Reatribua os atendentes");
    const button = findButton("Exclusão bloqueada");
    expect(button?.disabled).toBe(true);
    button?.click();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("focuses Cancelar instead of the destructive action", async () => {
    await renderDialog();
    await React.act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    const close = document.querySelector<HTMLButtonElement>('button[aria-label="Fechar"]')!;
    expect(close.className).toContain("h-8");
    expect(close.className).toContain("w-8");
    expect(close.className).toContain("rounded-lg");
    expect(close.className).toContain("p-0");
    expect(close.className).toContain("border-border");
    expect(close.className).toContain("bg-control");
    expect(close.className).toContain("hover:bg-surface-3");
    const cancel = findButton("Cancelar")!;
    const confirm = findButton("Excluir")!;
    for (const action of [cancel, confirm]) {
      expect(action.className).toContain("min-h-8");
      expect(action.className).toContain("rounded-lg");
      expect(action.className).toContain("min-w-20");
    }
    expect(cancel.className).toContain("bg-surface-2");
    expect(confirm.className).toContain("bg-destructive");
    expect(document.activeElement).toBe(cancel);
    expect(cancel.className).toContain("hover:bg-surface-3");
    expect(cancel.className).not.toContain("hover:bg-accent");
  });

  it("keeps cancellation focused and available while dependencies are still loading", async () => {
    const onOpenChange = vi.fn();
    const loadImpact = vi
      .fn()
      .mockImplementation(() => new Promise<DeletionImpactPreview>(() => {}));
    await React.act(() =>
      root.render(
        <DeletionConfirmDialog
          open
          resourceKey="test:slow-record"
          onOpenChange={onOpenChange}
          loadImpact={loadImpact}
          onConfirm={vi.fn()}
        />,
      ),
    );
    await React.act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

    const cancel = findButton("Cancelar")!;
    expect(document.activeElement).toBe(cancel);
    expect(cancel.disabled).toBe(false);
    await React.act(() => cancel.click());
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("keeps deletion unavailable while loading and offers retry after a failure", async () => {
    let reject!: (reason?: unknown) => void;
    const loadImpact = vi
      .fn()
      .mockImplementationOnce(
        () => new Promise<DeletionImpactPreview>((_, fail) => (reject = fail)),
      )
      .mockResolvedValueOnce(baseImpact);
    await renderDialog(baseImpact, { loadImpact });

    expect(document.body.textContent).toContain("Carregando dependências");
    expect(findButton("Excluir")?.disabled).toBe(true);

    await React.act(() => reject(new Error("offline")));
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      "Não foi possível carregar os dados",
    );

    await React.act(() => findButton("Tentar novamente")!.click());
    await React.act(async () => Promise.resolve());
    expect(document.body.textContent).toContain("Registro retornado pelo backend");
  });

  it("updates the impact and requires another confirmation when the snapshot changed", async () => {
    const changedImpact: DeletionImpactPreview = {
      ...baseImpact,
      snapshotToken: "revision-2",
      dependencies: [{ ...baseImpact.dependencies[0], count: 8 }],
    };
    const loadImpact = vi
      .fn()
      .mockResolvedValueOnce(baseImpact)
      .mockResolvedValueOnce(changedImpact)
      .mockResolvedValueOnce(changedImpact);
    const onConfirm = vi.fn().mockResolvedValue({ status: "deleted" as const });
    await renderDialog(baseImpact, { loadImpact, onConfirm });

    await React.act(() => findButton("Excluir")!.click());
    await React.act(async () => Promise.resolve());

    expect(onConfirm).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Dependências atualizadas");
    expect(document.body.textContent).toContain(
      "Os vínculos mudaram desde que este diálogo foi aberto",
    );

    await React.act(() => findButton("Excluir")!.click());
    await React.act(async () => Promise.resolve());
    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ snapshotToken: "revision-2" }),
    );
  });

  it("confirms directly without rendering a reinforced text field", async () => {
    const directImpact: DeletionImpactPreview = {
      ...baseImpact,
      confirmation: {
        level: "standard",
        confirmLabel: "Confirmar",
      },
    };
    const { onConfirm } = await renderDialog(directImpact);
    const confirm = findButton("Confirmar")!;

    expect(document.querySelector("input")).toBeNull();
    expect(document.body.textContent).not.toContain("Confirmação reforçada");
    expect(confirm.disabled).toBe(false);

    await React.act(() => confirm.click());
    await React.act(async () => Promise.resolve());
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("does not offer an automatic resubmit after an unconfirmed commit result", async () => {
    const onConfirm = vi.fn().mockRejectedValue(new Error("unknown commit result"));
    await renderDialog(baseImpact, { onConfirm });

    await React.act(() => findButton("Excluir")!.click());
    await React.act(async () => Promise.resolve());

    expect(document.body.textContent).toContain(
      "Não foi possível confirmar o resultado da exclusão",
    );
    expect(findButton("Excluir")?.disabled).toBe(true);
    expect(findButton("Atualizar dados")).toBeDefined();
  });

  it("reloads the impact when the resource changes without closing the dialog", async () => {
    const secondImpact = {
      ...baseImpact,
      snapshotToken: "resource-b-revision",
      record: { ...baseImpact.record, name: "Segundo registro" },
    };
    const loadFirst = vi.fn().mockResolvedValue(baseImpact);
    const loadSecond = vi.fn().mockResolvedValue(secondImpact);
    const onOpenChange = vi.fn();
    const onConfirm = vi.fn().mockResolvedValue({ status: "deleted" as const });

    await React.act(() =>
      root.render(
        <DeletionConfirmDialog
          open
          resourceKey="domain:resource-a"
          onOpenChange={onOpenChange}
          loadImpact={loadFirst}
          onConfirm={onConfirm}
        />,
      ),
    );
    await React.act(async () => Promise.resolve());
    expect(document.body.textContent).toContain("Registro retornado pelo backend");

    await React.act(() =>
      root.render(
        <DeletionConfirmDialog
          open
          resourceKey="domain:resource-b"
          onOpenChange={onOpenChange}
          loadImpact={loadSecond}
          onConfirm={onConfirm}
        />,
      ),
    );
    await React.act(async () => Promise.resolve());

    expect(loadSecond).toHaveBeenCalledOnce();
    expect(document.body.textContent).toContain("Segundo registro");
  });

  it("does not mix callbacks and snapshots when the resource changes during verification", async () => {
    let resolveOldVerification!: (impact: DeletionImpactPreview) => void;
    const oldVerification = new Promise<DeletionImpactPreview>((resolve) => {
      resolveOldVerification = resolve;
    });
    const secondImpact = {
      ...baseImpact,
      snapshotToken: "resource-b-revision",
      record: { ...baseImpact.record, name: "Segundo registro" },
    };
    const loadFirst = vi
      .fn()
      .mockResolvedValueOnce(baseImpact)
      .mockImplementationOnce(() => oldVerification);
    const loadSecond = vi.fn().mockResolvedValue(secondImpact);
    const confirmFirst = vi.fn().mockResolvedValue({ status: "deleted" as const });
    const confirmSecond = vi.fn().mockResolvedValue({ status: "deleted" as const });
    const onOpenChange = vi.fn();

    await React.act(() =>
      root.render(
        <DeletionConfirmDialog
          open
          resourceKey="domain:resource-a"
          onOpenChange={onOpenChange}
          loadImpact={loadFirst}
          onConfirm={confirmFirst}
        />,
      ),
    );
    await React.act(async () => Promise.resolve());
    await React.act(() => findButton("Excluir")!.click());

    await React.act(() =>
      root.render(
        <DeletionConfirmDialog
          open
          resourceKey="domain:resource-b"
          onOpenChange={onOpenChange}
          loadImpact={loadSecond}
          onConfirm={confirmSecond}
        />,
      ),
    );
    await React.act(async () => Promise.resolve());
    await React.act(() => resolveOldVerification(baseImpact));
    await React.act(async () => Promise.resolve());

    expect(confirmFirst).not.toHaveBeenCalled();
    expect(confirmSecond).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Segundo registro");
  });
});

function findButton(label: string) {
  return Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
    (button) => button.textContent?.trim() === label,
  );
}
