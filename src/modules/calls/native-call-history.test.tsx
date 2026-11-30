// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { NativeCallHistory } from "./native-call-history";
const request = vi.hoisted(() => vi.fn(async () => []));
vi.mock("@/lib/trixus-api", () => ({ apiRequest: request }));
it("loads the inline call history only while its toggle is enabled", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div"),
    root = createRoot(host);
  document.body.append(host);
  try {
    await React.act(() =>
      root.render(<NativeCallHistory conversationId="conversation" inline dark />),
    );
    expect(request).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain("Nenhuma chamada registrada.");
    const toggle = host.querySelector<HTMLButtonElement>('[role="switch"]')!;
    await React.act(async () => {
      toggle.click();
    });
    expect(request).toHaveBeenCalledWith("/conversations/conversation/calls");
    expect(host.textContent).toContain("Nenhuma chamada registrada.");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await React.act(() => toggle.click());
    expect(host.textContent).not.toContain("Nenhuma chamada registrada.");
  } finally {
    await React.act(() => root.unmount());
    host.remove();
  }
});
