// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { MaskedDateControl } from "./masked-date-control";
import { maskDateValue, parseDateValue } from "@/lib/masked-date-value";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
it("masks dates and date-times and rejects impossible calendar values", () => {
  expect(maskDateValue("16112026", false)).toBe("16/11/2026");
  expect(maskDateValue("161120261435", true)).toBe("16/11/2026 14:35");
  expect(parseDateValue("16/11/2026 14:35", true)).toBe("2026-11-16T14:35");
  expect(parseDateValue("31/02/2026", false)).toBeNull();
  expect(parseDateValue("01/01/0000", false)).toBeNull();
  expect(parseDateValue("16/11/2026 25:00", true)).toBeNull();
});
it("preserves ISO callbacks for masked typing and native calendar selection", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const received: string[] = [];
  await React.act(() =>
    root.render(
      <MaskedDateControl
        type="datetime-local"
        value=""
        onChange={(e) => received.push(e.target.value)}
      />,
    ),
  );
  const text = host.querySelector('input[type="text"]') as HTMLInputElement;
  await React.act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      text,
      "161120261435",
    );
    text.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(text.value).toBe("16/11/2026 14:35");
  expect(received).toContain("2026-11-16T14:35");
  await React.act(() => text.focus());
  const native = host.querySelector('input[type="datetime-local"]') as HTMLInputElement;
  await React.act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      native,
      "2026-12-01T09:30",
    );
    native.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(received.at(-1)).toBe("2026-12-01T09:30");
  expect(text.value).toBe("01/12/2026 09:30");
  await React.act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(text, "1");
    text.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(text.value).toBe("1");
  expect(text.validity.customError).toBe(true);
  await React.act(() => root.unmount());
  host.remove();
});
it("keeps protected date fields and calendar read-only", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const change = vi.fn();
  await React.act(() =>
    root.render(<MaskedDateControl type="date" readOnly value="2026-11-16" onChange={change} />),
  );
  expect((host.querySelector('input[type="text"]') as HTMLInputElement).readOnly).toBe(true);
  expect((host.querySelector("button") as HTMLButtonElement).disabled).toBe(true);
  expect(change).not.toHaveBeenCalled();
  await React.act(() => root.unmount());
});
it("preserves readonly FormData and directs refs to the visible field", async () => {
  const host = document.createElement("form");
  document.body.append(host);
  const root = createRoot(host);
  const ref = React.createRef<HTMLInputElement>();
  await React.act(() =>
    root.render(
      <MaskedDateControl ref={ref} name="startsAt" type="date" readOnly value="2026-11-16" />,
    ),
  );
  expect(new FormData(host).get("startsAt")).toBe("2026-11-16");
  ref.current?.focus();
  expect(document.activeElement).toBe(host.querySelector('input[type="text"]'));
  await React.act(() => root.unmount());
  host.remove();
});
it("keeps min/max constraints effective when entering a masked date", async () => {
  const host = document.createElement("form");
  document.body.append(host);
  const root = createRoot(host);
  await React.act(() =>
    root.render(
      <MaskedDateControl type="date" min="2026-11-10" max="2026-11-20" defaultValue="2026-11-16" />,
    ),
  );
  const input = host.querySelector('input[type="text"]') as HTMLInputElement;
  await React.act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      input,
      "21112026",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(input.validity.customError).toBe(true);
  expect(host.checkValidity()).toBe(false);
  await React.act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      input,
      "19112026",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(input.validity.valid).toBe(true);
  expect(host.checkValidity()).toBe(true);
  await React.act(() => root.unmount());
  host.remove();
});
