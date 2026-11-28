// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { Modal } from "../modal";
import { NativeColorInput } from "./native-color-input";

it("closes the palette on one outside click and the parent on the next, preserving draft", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const close = vi.fn();
  const change = vi.fn((event: React.ChangeEvent<HTMLInputElement>) => event.target.value);
  try {
    await React.act(() =>
      root.render(
        <Modal open title="Editar" onClose={close}>
          <input aria-label="Nome" defaultValue="Rascunho" />
          <NativeColorInput aria-label="Cor" value="#F4B400" onChange={change} />
        </Modal>,
      ),
    );
    const trigger = document.querySelector<HTMLInputElement>("[data-native-color-picker]")!;
    await React.act(() => trigger.click());
    expect(document.querySelector("[data-color-palette]")).not.toBeNull();
    await React.act(() =>
      document.querySelector<HTMLButtonElement>('button[aria-label="Cor #3B82F6"]')!.click(),
    );
    expect(change).toHaveBeenCalled();
    expect(change.mock.results[0].value).toBe("#3B82F6");
    const backdrop = document.querySelector<HTMLElement>("[data-modal-backdrop]")!;
    await React.act(() => backdrop.click());
    expect(document.querySelector("[data-color-palette]")).toBeNull();
    expect(close).not.toHaveBeenCalled();
    expect(document.querySelector<HTMLInputElement>('input[aria-label="Nome"]')!.value).toBe(
      "Rascunho",
    );
    await React.act(() => backdrop.click());
    expect(close).toHaveBeenCalledOnce();
  } finally {
    await React.act(() => root.unmount());
    host.remove();
  }
});
it("supports keyboard opening and Escape without dismissing the parent", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const close = vi.fn();
  try {
    await React.act(() =>
      root.render(
        <Modal open title="Editar" onClose={close}>
          <NativeColorInput aria-label="Cor" defaultValue="#FFFFFF" />
        </Modal>,
      ),
    );
    const trigger = document.querySelector<HTMLInputElement>("[data-native-color-picker]")!;
    await React.act(() =>
      trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })),
    );
    expect(document.querySelector("[data-color-palette]")).not.toBeNull();
    await React.act(() =>
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
    );
    expect(document.querySelector("[data-color-palette]")).toBeNull();
    expect(close).not.toHaveBeenCalled();
    await React.act(() =>
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
    );
    expect(close).toHaveBeenCalledOnce();
  } finally {
    await React.act(() => root.unmount());
    host.remove();
  }
});
