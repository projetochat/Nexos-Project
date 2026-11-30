// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { useNativeCallHost, prepareCallInvitation } from "./native-call-context";
import { apiRequest } from "@/lib/trixus-api";
import { NativeCallHostProvider, NativeCallConversationHost } from "./native-call-host-context";
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (selector: (s: unknown) => unknown) =>
    selector({ user: { permissions: ["chat.calls.create"] } }),
}));
const counters = vi.hoisted(() => ({ mounts: 0, ends: 0 }));
vi.mock("@/lib/trixus-api", () => ({
  apiRequest: vi.fn(async (path: string) =>
    path.endsWith("/capabilities")
      ? { enabled: true }
      : {
          id: "room-a",
          conversationId: "a",
          inviteStatus: "QUEUED",
          inviteToken: "test",
          inviteUrl: "https://own.invalid",
        },
  ),
}));
vi.mock("./native-call-launcher", () => ({
  NativeCallLauncher: () => {
    React.useEffect(() => {
      counters.mounts++;
      return () => {
        counters.ends++;
      };
    }, []);
    return <div data-testid="call">Call A</div>;
  },
}));
let root: ReturnType<typeof createRoot> | undefined, container: HTMLDivElement;
afterEach(async () => {
  await React.act(async () => root?.unmount());
  container?.remove();
  counters.mounts = 0;
  counters.ends = 0;
});
it("keeps the room in its originating conversation without recreating media while switching contacts", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  function OpenCall() {
    const call = useNativeCallHost();
    return (
      <button onClick={() => void call.send("a", prepareCallInvitation())}>
        Open existing call
      </button>
    );
  }
  const render = (id: string) =>
    React.act(async () => {
      root!.render(
        <NativeCallHostProvider>
          <NativeCallConversationHost conversationId={id} />
          <OpenCall />
        </NativeCallHostProvider>,
      );
    });
  await render("a");
  expect(
    container.querySelector('[data-native-call-conversation="a"] [data-testid="call"]'),
  ).not.toBeNull();
  await render("b");
  expect(container.querySelector('[data-testid="call"]')).toBeNull();
  expect(counters.mounts).toBe(1);
  expect(counters.ends).toBe(0);
  await render("a");
  expect(
    container.querySelector('[data-native-call-conversation="a"] [data-testid="call"]'),
  ).not.toBeNull();
  expect(counters.mounts).toBe(1);
  await React.act(async () => container.querySelector<HTMLButtonElement>("button")!.click());
  expect(counters.mounts).toBe(1);
  expect(
    vi.mocked(apiRequest).mock.calls.filter(([, options]) => options?.method === "POST"),
  ).toHaveLength(0);
});
