// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { CallInviteActions } from "./call-invite-actions";
it("keeps the invitation status and explicit send action together without sending on render", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container),
    send = vi.fn();
  try {
    await React.act(async () =>
      root.render(
        <CallInviteActions
          url="https://example.invalid/c#invite"
          onInvite={send}
          error="Convite ainda não confirmado. Retome o envio preparado ou encerre esta chamada."
        />,
      ),
    );
    const section = container.querySelector('[aria-label="Convite da chamada"]')!;
    expect(section.querySelector('[role="alert"]')?.textContent).toContain(
      "O envio do convite ainda não foi confirmado.",
    );
    expect(send).not.toHaveBeenCalled();
    const button = Array.from(section.querySelectorAll("button")).find((node) =>
      node.textContent?.includes("Enviar convite"),
    )!;
    await React.act(async () => button.click());
    expect(send).toHaveBeenCalledOnce();
  } finally {
    await React.act(async () => root.unmount());
    container.remove();
  }
});
