// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { useNativeCallHost, prepareCallInvitation } from "./native-call-context";
import { apiRequest } from "@/lib/trixus-api";
import { NativeCallHostProvider, NativeCallConversationHost } from "./native-call-host-context";
vi.mock("@/lib/unified-session-runtime", () => ({
  captureUnifiedSessionRequestGuard: () => () => {},
  onUnifiedSessionContextBoundary: () => () => {},
  usePresentedSession: (selector: (s: unknown) => unknown) =>
    selector({ user: { id: "user", empresaId: "tenant", permissions: ["chat.calls.create"] } }),
}));
const counters = vi.hoisted(() => ({ mounts: 0, ends: 0, token: "" }));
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
  NativeCallLauncher: ({ initialRoom }: { initialRoom: { inviteToken: string } }) => {
    counters.token = initialRoom.inviteToken;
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
  sessionStorage.clear();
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

it("recovers the prepared invitation only after the server restores the same authorized room", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const token = "a".repeat(43);
  sessionStorage.setItem(
    "trixus-call-room:tenant:user",
    JSON.stringify({
      id: "room-a",
      conversationId: "a",
      inviteToken: token,
      inviteUrl: "https://own.invalid/c#" + token,
    }),
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await React.act(async () =>
    root!.render(
      <NativeCallHostProvider>
        <NativeCallConversationHost conversationId="a" />
      </NativeCallHostProvider>,
    ),
  );
  expect(counters.token).toBe(token);
});

it("opens a second contact room without unmounting the first room", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.mocked(apiRequest).mockImplementation(async (path, options) => {
    if (path.endsWith("/capabilities")) return { enabled: true } as never;
    if (options?.method === "POST") {
      const { conversationId } = JSON.parse(options.body as string);
      return {
        id: `room-${conversationId}`,
        conversationId,
        inviteUrl: "https://own.invalid",
        inviteToken: "test",
      } as never;
    }
    if (path.includes("conversationId=b")) return null as never;
    return {
      id: "room-a",
      conversationId: "a",
      inviteUrl: "https://own.invalid",
      inviteToken: "test",
    } as never;
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  function OpenCall() {
    const call = useNativeCallHost();
    return <button onClick={() => void call.send("b", prepareCallInvitation())}>Open B</button>;
  }
  const render = async (id: string) =>
    React.act(async () =>
      root!.render(
        <NativeCallHostProvider>
          <NativeCallConversationHost conversationId={id} />
          <OpenCall />
        </NativeCallHostProvider>,
      ),
    );
  await render("a");
  expect(counters.mounts).toBe(1);
  await render("b");
  await React.act(async () => container.querySelector<HTMLButtonElement>("button")!.click());
  expect(counters.mounts).toBe(2);
  expect(counters.ends).toBe(0);
  await render("a");
  expect(
    container.querySelector('[data-native-call-conversation="a"] [data-testid="call"]'),
  ).not.toBeNull();
  expect(counters.mounts).toBe(2);
  expect(counters.ends).toBe(0);
});
