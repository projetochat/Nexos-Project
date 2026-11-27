// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { RecordActionGroup } from "./record-action-group";
let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it("uses available container width and responds to resizing without viewport changes", () => {
  let available = 100;
  let notify = () => {};
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        notify = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.hasAttribute("data-adaptive-record-actions") ? available : 200;
  });
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(200);
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <RecordActionGroup>
        <button title="Editar">E</button>
        <button title="Excluir" disabled>
          X
        </button>
      </RecordActionGroup>,
    ),
  );
  expect(host.querySelector('[data-adaptive-record-actions="menu"]')).not.toBeNull();
  expect(host.querySelector('button[aria-label="Ações"]')).not.toBeNull();
  available = 300;
  act(() => notify());
  expect(host.querySelector('[data-adaptive-record-actions="buttons"]')).not.toBeNull();
  expect(host.querySelector('button[aria-label="Ações"]')).toBeNull();
});
it("does not wrap an already adaptive child into another menu", () => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(50);
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(180);
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <RecordActionGroup>
        <RecordActionGroup>
          <button title="Editar">Editar</button>
          <button title="Excluir">Excluir</button>
        </RecordActionGroup>
      </RecordActionGroup>,
    ),
  );
  expect(host.querySelectorAll('button[aria-label="Ações"]')).toHaveLength(1);
});
