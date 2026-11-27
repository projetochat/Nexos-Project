// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: () => ({ data: undefined }),
}));
vi.mock("@/lib/perms", () => ({ useChatPerms: () => ({ bloquear_contatos: true }) }));
vi.mock("@/lib/unified-session-runtime", async (original) => ({
  ...(await original<typeof import("@/lib/unified-session-runtime")>()),
  usePresentedSession: (select: TestSessionSelector) =>
    select({ user: { id: "u", empresaId: "t", permissions: [] } }),
}));
import { ContactPanel } from "./conversation";
it("keeps the block control mounted during protocol loading but disables execution until destination is authorized", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const render = (canBlock: boolean | undefined, id: string) => (
    <ContactPanel
      contactId="same-contact"
      conversationId={id}
      canBlock={canBlock}
      onClose={() => {}}
    />
  );
  try {
    await React.act(() => root.render(render(true, "one")));
    const button = [...host.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Bloquear contato"),
    )!;
    expect(button).toBeTruthy();
    expect(button.disabled).toBe(false);
    await React.act(() => root.render(render(undefined, "two")));
    expect(host.contains(button)).toBe(true);
    expect(button.disabled).toBe(true);
    await React.act(() => root.render(render(true, "two")));
    expect(host.contains(button)).toBe(true);
    expect(button.disabled).toBe(false);
    await React.act(() => root.render(render(false, "three")));
    expect(host.contains(button)).toBe(false);
  } finally {
    await React.act(() => root.unmount());
    host.remove();
  }
});

// Session-hook mock accepts only the public identity fields exercised by this fixture.
type TestSessionSelector = (snapshot: {
  user: {
    id?: string;
    empresaId?: string;
    roleKey?: string;
    permissions?: string[];
    [key: string]: unknown;
  } | null;
  hydrated?: boolean;
}) => unknown;
