// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { defaultMenuLayout, type MenuLayout } from "@/lib/menu-layout";
const state = vi.hoisted(() => ({
  user: { id: "user-a", empresaId: "tenant-a", roleKey: "agent" },
  canConfigure: true,
  records: new Map<string, { revision: number; configuration: unknown }>(),
}));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (select: (snapshot: typeof state) => unknown) => select(state),
  captureUnifiedSessionRequestGuard: () => {
    const id = state.user.id,
      tenant = state.user.empresaId;
    return () => {
      if (id !== state.user.id || tenant !== state.user.empresaId)
        throw new Error("Contexto mudou.");
    };
  },
}));
vi.mock("@/lib/trixus-api", () => ({
  organizationApi: {
    menu: vi.fn(async () => ({
      ...(state.records.get(state.user.empresaId) ?? { revision: 0, configuration: null }),
      canConfigure: state.canConfigure,
    })),
    updateMenu: vi.fn(async (configuration: MenuLayout | null, expectedRevision: number) => {
      if (!state.canConfigure) throw new Error("Sem permissão.");
      const stored = state.records.get(state.user.empresaId);
      if ((stored?.revision ?? 0) !== expectedRevision)
        throw new Error("O menu foi alterado por outra pessoa.");
      const result = { revision: expectedRevision + 1, configuration };
      state.records.set(state.user.empresaId, result);
      return { ...result, canConfigure: true };
    }),
  },
}));
import { useMenuLayout } from "./use-menu-layout";
it("compartilha menu da tenant, controla edição e impede conflito ou mistura entre tenants", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  state.records.clear();
  localStorage.setItem(
    "trixus.menu-layout.v1:" + JSON.stringify(["tenant-a", "user-a"]),
    "invalid-personal-menu",
  );
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let current: ReturnType<typeof useMenuLayout>;
  function Probe() {
    current = useMenuLayout();
    return <output>{current.raw}</output>;
  }
  async function render() {
    await React.act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <Probe />
        </QueryClientProvider>,
      );
      await new Promise((r) => setTimeout(r, 20));
    });
    await React.act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
  }
  try {
    await render();
    expect(current!.layout).toBeNull();
    expect(current!.canConfigure).toBe(true);
    const menu = defaultMenuLayout([
      { title: "Geral", items: [{ to: "/cadastros/contatos", label: "Contatos" }] },
    ]);
    const previousScope = current!.scope;
    await React.act(() => current!.save(menu, current!.raw, current!.scope));
    await vi.waitFor(async () => {
      // Query notifications may be scheduled after the save promise settles.
      // Flush React updates on every observation instead of assuming a fixed delay.
      await React.act(async () => {
        await Promise.resolve();
      });
      expect(current!.layout).toEqual(menu);
    });
    state.user = { ...state.user, id: "user-b" };
    state.canConfigure = false;
    await render();
    expect(current!.layout).toEqual(menu);
    expect(current!.canConfigure).toBe(false);
    await expect(current!.save(null, current!.raw, current!.scope)).rejects.toThrow("perfil");
    state.user = { ...state.user, id: "user-a" };
    state.canConfigure = true;
    await render();
    state.records.set("tenant-a", { revision: 2, configuration: menu });
    await expect(current!.save(null, "1", current!.scope)).rejects.toThrow("outra pessoa");
    state.user = { ...state.user, empresaId: "tenant-b" };
    await render();
    expect(current!.layout).toBeNull();
    await expect(current!.save(menu, "0", previousScope)).rejects.toThrow("empresa mudou");
    const legacyMenu = {
      groups: [{ id: "custom", title: "Atendimento", items: ["/chat/inbox"] }],
      hidden: ["/chat/inbox"],
    };
    state.records.set("tenant-b", { revision: 7, configuration: legacyMenu });
    await React.act(async () => {
      await current!.refetch();
    });
    await render();
    expect(current!.raw).toBe("7");
    expect(current!.layout).toEqual({
      groups: [{ id: "custom", title: "Atendimento", items: ["/chat"] }],
      hidden: ["/chat"],
    });
    expect(state.records.get("tenant-b")).toEqual({ revision: 7, configuration: legacyMenu });
    state.user = { ...state.user, roleKey: "customer_portal" };
    await render();
    expect(current!.available).toBe(false);
  } finally {
    await React.act(() => root.unmount());
    client.clear();
    host.remove();
    localStorage.clear();
  }
});
