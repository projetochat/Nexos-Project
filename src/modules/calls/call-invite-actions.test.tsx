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
it("keeps send and copy available after success and confirms inside each button", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div"),
    root = createRoot(host),
    send = vi.fn(),
    copy = vi.fn(async () => {});
  const previous = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: copy } });
  try {
    await React.act(() =>
      root.render(
        <CallInviteActions url="https://example.invalid/c#stable" onInvite={send} invited />,
      ),
    );
    const sendButton = host.querySelector<HTMLButtonElement>('[title="Enviar convite novamente"]')!;
    expect(sendButton.textContent).toContain("Convite enviado");
    expect(sendButton.disabled).toBe(false);
    await React.act(() => {
      sendButton.click();
      sendButton.click();
    });
    expect(send).toHaveBeenCalledTimes(2);
    await React.act(async () =>
      host.querySelector<HTMLButtonElement>('[title="Copiar link"]')!.click(),
    );
    const copyButton = host.querySelector<HTMLButtonElement>('[title="Copiar link novamente"]')!;
    expect(copyButton.textContent).toContain("Link copiado");
    await React.act(async () => copyButton.click());
    expect(copy).toHaveBeenCalledTimes(2);
    expect(host.querySelector('[role="status"]')).toBeNull();
  } finally {
    await React.act(() => root.unmount());
    if (previous) Object.defineProperty(navigator, "clipboard", previous);
    else Reflect.deleteProperty(navigator, "clipboard");
  }
});
