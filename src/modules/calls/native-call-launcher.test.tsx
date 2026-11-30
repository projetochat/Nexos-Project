import { CallWindowMaximizeContext } from "@/components/trixus-library/call-window-context";
// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { NativeCallLauncher } from "./native-call-launcher";
const state = vi.hoisted(() => ({ active: false }));
vi.mock("@/lib/trixus-api", () => ({
  apiRequest: vi.fn(async () => ({ enabled: true, canConfigureTranscription: false })),
}));
vi.mock("@/components/trixus-library", () => ({
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{children}</button>
  ),
}));
vi.mock("./native-call-history", () => ({ NativeCallHistory: () => null }));
vi.mock("./native-call-settings", () => ({ NativeCallSettings: () => null }));
vi.mock("./native-call-room", () => ({
  NativeCallRoomView: ({ onInProgress }: { onInProgress: (v: boolean) => void }) => {
    React.useEffect(() => onInProgress(state.active), [onInProgress]);
    const maximize = React.useContext(CallWindowMaximizeContext);
    return (
      <div>
        Room content
        <button aria-label="Maximizar chamada na conversa" onClick={() => maximize?.()}>
          Maximizar
        </button>
      </div>
    );
  },
}));
let root: ReturnType<typeof createRoot>, container: HTMLDivElement;
afterEach(async () => {
  await React.act(async () => root.unmount());
  container.remove();
});
it.each([false, true])(
  "allows minimizing and only offers close before a call starts (active=%s)",
  async (active) => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    state.active = active;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await React.act(async () =>
      root.render(
        <NativeCallLauncher
          conversationId="a"
          initialRoom={{ id: "test", conversationId: "a", inviteStatus: "QUEUED" } as never}
          onAvailable={() => {}}
          onClose={() => {}}
        />,
      ),
    );
    expect(!!container.querySelector('[aria-label="Fechar chamada"]')).toBe(!active);
    const region = container.querySelector("section")!;
    expect(region.style.maxHeight).toBe("min(520px, calc(100% - 24px))");
    expect(region.style.width).toBe("calc(100% - 24px)");
    await React.act(async () =>
      container
        .querySelector<HTMLButtonElement>('[aria-label="Maximizar chamada na conversa"]')!
        .click(),
    );
    expect(region.getAttribute("data-maximized")).toBe("true");
    expect(region.style.top).toBe("12px");
    expect(region.style.left).toBe("12px");
    expect(region.style.maxWidth).toBe("none");
    expect(container.textContent).toContain("Room content");
    await React.act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Minimizar chamada"]')!.click(),
    );
    expect(container.querySelector('[aria-label="Expandir chamada"]')).not.toBeNull();
    expect(container.querySelector(".hidden")?.textContent).toContain("Room content");
  },
);
