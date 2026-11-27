// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { Button, Input } from "./ui-kit";
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
import { toast } from "sonner";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
  vi.clearAllMocks();
});
async function fixture() {
  const save = vi.fn(),
    cancel = vi.fn(),
    outsideSave = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await React.act(() =>
    root.render(
      <>
        <section role="dialog">
          <label>
            Início
            <Input type="date" />
          </label>
          <label>
            Fim
            <Input type="datetime-local" />
          </label>
          <Button onClick={save}>Salvar</Button>
          <Button onClick={cancel}>Cancelar</Button>
        </section>
        <section role="dialog">
          <Button onClick={outsideSave}>Salvar</Button>
        </section>
      </>,
    ),
  );
  cleanup = async () => {
    await React.act(() => root.unmount());
    host.remove();
  };
  const buttons = host.querySelectorAll<HTMLButtonElement>("button[data-save-action]");
  return {
    host,
    save,
    cancel,
    outsideSave,
    buttons,
    dates: host.querySelectorAll<HTMLInputElement>("input[data-masked-date-input]"),
  };
}
async function type(input: HTMLInputElement, value: string) {
  await React.act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
it("blocks click saves and reports every invalid optional date without erasing its draft", async () => {
  const f = await fixture();
  await type(f.dates[0], "31/02/2026");
  await type(f.dates[1], "16/11/2026 25:10");
  await React.act(() => f.buttons[0].click());
  expect(f.save).not.toHaveBeenCalled();
  expect(toast.error).toHaveBeenCalledWith("Corrija os campos de data: Início, Fim.", {
    position: "top-right",
  });
  expect(f.dates[0].value).toBe("31/02/2026");
  expect(document.activeElement).toBe(f.dates[0]);
});
it("preserves cancellation, dialog isolation and saving after the draft is corrected", async () => {
  const f = await fixture();
  await type(f.dates[0], "31/02/2026");
  await React.act(() => f.host.querySelector<HTMLButtonElement>("[data-cancel-action]")!.click());
  expect(f.cancel).toHaveBeenCalledOnce();
  await React.act(() => f.buttons[1].click());
  expect(f.outsideSave).toHaveBeenCalledOnce();
  await type(f.dates[0], "28/02/2026");
  await React.act(() => f.buttons[0].click());
  expect(f.save).toHaveBeenCalledOnce();
});
it("does not intercept missing required fields, leaving aggregate validation to the form", async () => {
  const f = await fixture();
  f.dates[0].required = true;
  await React.act(() => f.buttons[0].click());
  expect(f.save).toHaveBeenCalledOnce();
  expect(toast.error).not.toHaveBeenCalled();
});
