// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi } from "vitest";
import { RecordAction } from "./record-action";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const icon = <svg aria-hidden="true" />;

it("preserves native click/double-click events so card actions do not trigger the card", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const action = vi.fn(),
    parentClick = vi.fn(),
    parentDoubleClick = vi.fn();
  await React.act(() =>
    root.render(
      <div onClick={parentClick} onDoubleClick={parentDoubleClick}>
        <RecordAction
          icon={icon}
          label="Visualizar grupo"
          onClick={(event) => {
            event.stopPropagation();
            action(event.currentTarget);
          }}
          onDoubleClick={(event) => event.stopPropagation()}
        />
      </div>,
    ),
  );
  const button = host.querySelector("button")!;
  await React.act(() => {
    button.click();
    button.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  });
  expect(action).toHaveBeenCalledExactlyOnceWith(button);
  expect(parentClick).not.toHaveBeenCalled();
  expect(parentDoubleClick).not.toHaveBeenCalled();
  await React.act(() => root.unmount());
});

it("keeps disabled actions inert and exposes native refs/labels without changing the shared dimensions", async () => {
  const host = document.createElement("div"),
    root = createRoot(host),
    action = vi.fn();
  const ref = React.createRef<HTMLButtonElement>();
  await React.act(() =>
    root.render(
      <RecordAction
        ref={ref}
        icon={icon}
        label="Excluir"
        ariaLabel="Excluir exemplo"
        disabled
        onClick={action}
      />,
    ),
  );
  const button = host.querySelector("button")!;
  await React.act(() => button.click());
  expect(action).not.toHaveBeenCalled();
  expect(ref.current).toBe(button);
  expect(button.type).toBe("button");
  expect(button.getAttribute("aria-label")).toBe("Excluir exemplo");
  expect(button.className).toContain("h-9 w-9");
  expect(button.querySelector("svg")?.classList.contains("h-4")).toBe(true);
  await React.act(() => root.unmount());
});

it("passes dictionary forced-hover markers and semantic action styles through the real shared button", async () => {
  const host = document.createElement("div"),
    root = createRoot(host);
  await React.act(() =>
    root.render(
      <RecordAction
        icon={icon}
        label="Visualizar"
        success
        data-dictionary-hover="true"
        data-testid="demo"
        aria-label="Visualizar exemplo"
        onClick={() => undefined}
      />,
    ),
  );
  const button = host.querySelector("button")!;
  expect(button.getAttribute("data-dictionary-hover")).toBe("true");
  expect(button.getAttribute("data-testid")).toBe("demo");
  expect(button.getAttribute("aria-label")).toBe("Visualizar exemplo");
  expect(button.className).toContain("action-hover-success");
  expect(button.className).toContain("bg-control");
  expect(button.getAttribute("data-record-control")).toBe("true");
  await React.act(() => root.unmount());
});
