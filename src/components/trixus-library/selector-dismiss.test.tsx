// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { Modal } from "../modal";
import { TagMultiSelect } from "./tag-multi-select";

it("consumes one complete outside gesture, preserving modal and draft", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const close = vi.fn();
  try {
    await React.act(() =>
      root.render(
        <Modal open title="Contato" onClose={close}>
          <input aria-label="Nome" defaultValue="Rascunho" />
          <TagMultiSelect
            tags={[{ id: "tag", nome: "Teste", cor: "#ff0000" }]}
            selectedIds={[]}
            onChange={() => {}}
          />
        </Modal>,
      ),
    );
    const trigger = Array.from(document.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Selecione"),
    )!;
    await React.act(() => trigger.click());
    expect(document.body.textContent).toContain("Confirmar seleção");
    const backdrop = document.querySelector<HTMLElement>("[data-modal-backdrop]")!;
    await React.act(() => {
      backdrop.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true }));
      backdrop.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      backdrop.click();
    });
    expect(document.body.textContent).not.toContain("Confirmar seleção");
    expect(close).not.toHaveBeenCalled();
    expect(document.querySelector<HTMLInputElement>('[aria-label="Nome"]')!.value).toBe("Rascunho");
    await React.act(() => backdrop.click());
    expect(close).toHaveBeenCalledOnce();
  } finally {
    await React.act(() => root.unmount());
    host.remove();
  }
});

it("preserves the parent when a portalled list closes on pointerdown before click", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const close = vi.fn();
  function Example() {
    const [open, setOpen] = React.useState(true);
    React.useEffect(() => {
      if (!open) return;
      const handler = () => setOpen(false);
      document.addEventListener("pointerdown", handler);
      return () => document.removeEventListener("pointerdown", handler);
    }, [open]);
    return (
      <Modal open title="Contato" onClose={close}>
        {open && <div role="listbox">Opções</div>}
      </Modal>
    );
  }
  try {
    await React.act(() => root.render(<Example />));
    const backdrop = document.querySelector<HTMLElement>("[data-modal-backdrop]")!;
    await React.act(() =>
      backdrop.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true })),
    );
    expect(document.querySelector('[role="listbox"]')).toBeNull();
    await React.act(() => backdrop.click());
    expect(close).not.toHaveBeenCalled();
    await React.act(() => {
      backdrop.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      backdrop.click();
    });
    expect(close).toHaveBeenCalledOnce();
  } finally {
    await React.act(() => root.unmount());
    host.remove();
  }
});

it("dismisses a managed listbox inside Modal without the boundary swallowing its click", async () => {
  const { SearchableSelect } = await import("../searchable-select");
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const close = vi.fn();
  try {
    await React.act(() =>
      root.render(
        <Modal open title="Contato" onClose={close}>
          <SearchableSelect
            label="Cliente"
            value=""
            options={[{ id: "", name: "Todos" }]}
            query=""
            onQuery={() => {}}
            onChange={() => {}}
            portal
          />
        </Modal>,
      ),
    );
    const field =
      document.querySelector<HTMLInputElement>('input[role="combobox"]') ??
      document.querySelector<HTMLInputElement>("input")!;
    await React.act(() => field.focus());
    expect(document.querySelector('[role="listbox"]')).not.toBeNull();
    const backdrop = document.querySelector<HTMLElement>("[data-modal-backdrop]")!;
    await React.act(() => {
      backdrop.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true }));
      backdrop.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      backdrop.click();
    });
    expect(document.querySelector('[role="listbox"]')).toBeNull();
    expect(close).not.toHaveBeenCalled();
    await React.act(() => {
      field.blur();
      field.focus();
    });
    expect(document.querySelector('[role="listbox"]')).not.toBeNull();
    {
      await React.act(() =>
        document.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        ),
      );
      expect(document.querySelector('[role="listbox"]')).toBeNull();
      expect(close).not.toHaveBeenCalled();
    }

    await React.act(() => {
      backdrop.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true }));
      backdrop.click();
    });
    expect(close).toHaveBeenCalledOnce();
  } finally {
    await React.act(() => root.unmount());
    host.remove();
  }
});
