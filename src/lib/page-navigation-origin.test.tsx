// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import {
  createRootRoute,
  createRoute,
  createRouter,
  createMemoryHistory,
  RouterProvider,
  Link,
  useRouterState,
} from "@tanstack/react-router";
import { expect, it } from "vitest";
import {
  navigationOriginState,
  pageNavigationOrigin,
  showHubReturn,
} from "./page-navigation-origin";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
it.each(["registrations", "settings"] as const)(
  "uses %s origin instead of menu presence",
  (hub) => {
    const path = hub === "registrations" ? "/cadastros/clientes" : "/configuracoes/empresas";
    for (const inSidebar of [true, false]) {
      expect(showHubReturn(hub, path, "sidebar", inSidebar)).toBe(false);
      expect(showHubReturn(hub, path, hub, inSidebar)).toBe(true);
    }
    expect(showHubReturn(hub, path, undefined, true)).toBe(false);
    expect(showHubReturn(hub, path, undefined, false)).toBe(true);
    expect(pageNavigationOrigin({ trixusNavigationOrigin: "not-an-origin" })).toBeUndefined();
  },
);
it("distinguishes the same URL, preserves origins between settings tabs and restores Back/Forward history", async () => {
  function Page() {
    const loc = useRouterState({ select: (s) => s.location });
    return (
      <>
        <Link to="/cadastros/clientes" state={navigationOriginState("registrations")}>
          Atalho clientes
        </Link>
        <Link to="/cadastros/clientes" state={navigationOriginState("sidebar")}>
          Sidebar clientes
        </Link>
        <Link to="/configuracoes/empresas" state={navigationOriginState("settings")}>
          Atalho empresa
        </Link>
        <Link to="/configuracoes/empresas" state={navigationOriginState("sidebar")}>
          Sidebar empresa
        </Link>
        <Link to="/configuracoes/empresas-financeiro" state={(previous) => previous}>
          Financeiro
        </Link>
        {showHubReturn("registrations", loc.pathname, pageNavigationOrigin(loc.state), true) && (
          <span>Todos os cadastros</span>
        )}
        {showHubReturn("settings", loc.pathname, pageNavigationOrigin(loc.state), true) && (
          <span>Todas as configurações</span>
        )}
      </>
    );
  }
  const parent = createRootRoute();
  const paths = [
    "/cadastros",
    "/cadastros/clientes",
    "/configuracoes/empresas",
    "/configuracoes/empresas-financeiro",
  ];
  const router = createRouter({
    history: createMemoryHistory({ initialEntries: ["/cadastros"] }),
    routeTree: parent.addChildren(
      paths.map((path) => createRoute({ getParentRoute: () => parent, path, component: Page })),
    ),
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const settle = async (fn: () => void | Promise<unknown>) => {
    await React.act(async () => {
      await fn();
      await new Promise((r) => setTimeout(r, 20));
    });
  };
  try {
    await settle(async () => {
      await router.load();
      root.render(<RouterProvider router={router} />);
    });
    const click = async (text: string) =>
      settle(
        () =>
          [...host.querySelectorAll("a")]
            .find((x) => x.textContent === text)!
            .dispatchEvent(
              new MouseEvent("click", { button: 0, bubbles: true }),
            ) as unknown as void,
      );
    await click("Atalho clientes");
    expect(host.textContent).toContain("Todos os cadastros");
    expect(router.state.location.href).toBe("/cadastros/clientes");
    await click("Sidebar clientes");
    expect(host.textContent).not.toContain("Todos os cadastros");
    await settle(() => router.history.back());
    expect(host.textContent).toContain("Todos os cadastros");
    await settle(() => router.history.forward());
    expect(host.textContent).not.toContain("Todos os cadastros");
    await click("Atalho empresa");
    expect(host.textContent).toContain("Todas as configurações");
    await click("Financeiro");
    expect(host.textContent).toContain("Todas as configurações");
    await click("Sidebar empresa");
    expect(host.textContent).not.toContain("Todas as configurações");
  } finally {
    await React.act(() => root.unmount());
    host.remove();
  }
});
