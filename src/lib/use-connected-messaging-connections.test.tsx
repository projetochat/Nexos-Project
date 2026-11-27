// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi } from "vitest";
const mock = vi.hoisted(() => ({
  scope: "tenant-a",
  query: vi.fn(),
  guard: vi.fn(),
  list: vi.fn().mockResolvedValue([]),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (options: { queryKey: readonly unknown[]; queryFn: () => Promise<unknown> }) => {
    mock.query(options);
    return { data: [] };
  },
}));
vi.mock("@/lib/unified-session-runtime", () => ({
  moduleSessionQueryKey: () => [mock.scope, "user"],
  captureUnifiedSessionRequestGuard: () => mock.guard,
}));
vi.mock("@/lib/trixus-api", () => ({ connectionsApi: { listChatScope: mock.list } }));
import { useConnectedMessagingConnections } from "./use-connected-messaging-connections";
it("scopes connection caches by session and rejects stale responses through the session guard", async () => {
  function View() {
    useConnectedMessagingConnections();
    return null;
  }
  const root = createRoot(document.createElement("div"));
  try {
    await React.act(() => root.render(<View />));
    const first = mock.query.mock.calls.at(-1)![0];
    mock.scope = "tenant-b";
    await React.act(() => root.render(<View />));
    const second = mock.query.mock.calls.at(-1)![0];
    expect(first.queryKey).not.toEqual(second.queryKey);
    mock.guard.mockImplementationOnce(() => {
      throw new DOMException("Stale", "AbortError");
    });
    await expect(first.queryFn()).rejects.toMatchObject({ name: "AbortError" });
  } finally {
    await React.act(() => root.unmount());
  }
});
