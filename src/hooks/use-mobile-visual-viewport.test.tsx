// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useMobileVisualViewport } from "./use-mobile-visual-viewport";
let root: Root, host: HTMLDivElement;
let viewport: EventTarget & { height: number; offsetTop: number; scale: number };
let media: EventTarget & { matches: boolean };
function Fixture({ enabled = true }: { enabled?: boolean }) {
  const ref = useMobileVisualViewport(enabled);
  return (
    <div ref={ref}>
      <input defaultValue="rascunho preservado" />
    </div>
  );
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  viewport = Object.assign(new EventTarget(), { height: 680, offsetTop: 0, scale: 1 });
  media = Object.assign(new EventTarget(), { matches: true });
  vi.stubGlobal("visualViewport", viewport);
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => media),
  );
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await React.act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
async function render(enabled = true) {
  await React.act(async () => root.render(<Fixture enabled={enabled} />));
  return host.firstElementChild as HTMLDivElement;
}
async function resize(height: number, top = 0) {
  viewport.height = height;
  viewport.offsetTop = top;
  await React.act(async () => {
    viewport.dispatchEvent(new Event("resize"));
  });
}
it("fits browser chrome and keyboard changes without remounting the draft", async () => {
  // Queue callbacks like the real browser; synchronous rAF would leave a stale frame id.
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    queueMicrotask(() => callback(0));
    return 1;
  });
  const shell = await render(),
    input = shell.querySelector("input")!;
  input.focus();
  expect(shell.style.height).toBe("680px");
  await resize(740);
  expect(shell.style.height).toBe("740px");
  await resize(340, 75);
  expect(shell.style.height).toBe("340px");
  expect(shell.style.minHeight).toBe("340px");
  expect(shell.style.top).toBe("75px");
  expect(shell.querySelector("input")).toBe(input);
  expect(input.value).toBe("rascunho preservado");
  expect(document.activeElement).toBe(input);
  await resize(680);
  expect(shell.style.height).toBe("680px");
});
it("preserves desktop layout and removes mobile overrides at the breakpoint", async () => {
  const shell = await render();
  media.matches = false;
  await React.act(async () => {
    media.dispatchEvent(new Event("change"));
  });
  expect(shell.getAttribute("style")).toBe("");
});
it("restores styles on disable and detaches viewport listeners", async () => {
  const remove = vi.spyOn(viewport, "removeEventListener");
  const shell = await render();
  await render(false);
  expect(shell.style.position).toBe("");
  expect(remove).toHaveBeenCalledWith("resize", expect.any(Function));
  expect(remove).toHaveBeenCalledWith("scroll", expect.any(Function));
});
it("uses the current window height when VisualViewport is unavailable", async () => {
  vi.stubGlobal("visualViewport", undefined);
  vi.stubGlobal("innerHeight", 612);
  const shell = await render();
  expect(shell.style.height).toBe("612px");
});
it("does not interfere with native pinch zoom", async () => {
  viewport.scale = 2;
  const shell = await render();
  expect(shell.style.height).toBe("");
});

it("ignores rubber-band offset when no editor is focused", async () => {
  viewport.offsetTop = 65;
  const shell = await render();
  expect(shell.style.top).toBe("0px");
});
