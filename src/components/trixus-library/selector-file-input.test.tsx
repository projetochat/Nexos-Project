// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { useSelectorDismiss } from "./use-selector-dismiss";

it("allows a photo menu to open its associated file input without consuming the file click", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const selected = vi.fn();
  function PhotoMenu() {
    const menu = React.useRef<HTMLDivElement>(null);
    const input = React.useRef<HTMLInputElement>(null);
    const [open, setOpen] = React.useState(true);
    useSelectorDismiss(open, [menu, input], () => setOpen(false));
    return (
      <>
        <div ref={menu}>
          {open && (
            <button
              onClick={() => {
                setOpen(false);
                input.current?.click();
              }}
            >
              Carregar foto
            </button>
          )}
        </div>
        <input ref={input} type="file" onClick={selected} hidden />
      </>
    );
  }
  try {
    await React.act(() => root.render(<PhotoMenu />));
    await React.act(() => host.querySelector("button")!.click());
    expect(selected).toHaveBeenCalledOnce();
    expect(selected.mock.calls[0][0].defaultPrevented).toBe(false);
  } finally {
    await React.act(() => root.unmount());
    host.remove();
  }
});
