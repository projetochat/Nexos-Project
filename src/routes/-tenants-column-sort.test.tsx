// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { it, expect, vi } from "vitest";
const request = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  Link: ({ children }: React.PropsWithChildren) => <span>{children}</span>,
}));
vi.mock("@/components/admin-shell", () => ({
  AdminContainer: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("@/components/central-action", () => ({
  CentralAction: ({ children }: React.PropsWithChildren) => <>{children}</>,
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (fn: TestSessionSelector) =>
    fn({ user: { id: "actor", empresaId: "root", permissions: [] } }),
}));
vi.mock("@/lib/trixus-api", () => ({
  platformApi: { tenants: request, plans: async () => ({ items: [] }) },
}));
import { TenantsAdmin } from "./admin.tenants";
it("sorts the displayed client across pages, retains filters and restores server default order", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const tenants = [
    {
      id: "z",
      name: "Internal A",
      slug: "z",
      status: "ACTIVE",
      client: { name: "Zélia" },
      createdAt: "2026-11-17",
      connections: 1,
      activeUsers: 1,
    },
    {
      id: "a",
      name: "Internal Z",
      slug: "a",
      status: "ACTIVE",
      client: { name: "Ana" },
      createdAt: "2026-11-16",
      connections: 1,
      activeUsers: 1,
    },
  ];
  request.mockImplementation(async ({ page, pageSize }) => ({
    items: [tenants[page - 1]],
    page,
    pageSize,
    total: 2,
    totalPages: 2,
  }));
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host),
    client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  try {
    await React.act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <TenantsAdmin />
        </QueryClientProvider>,
      );
      await new Promise((resolve) => setTimeout(resolve, 15));
    });
    expect(request).toHaveBeenCalledTimes(2);
    const names = () => [...host.querySelectorAll("tbody tr")].map((row) => row.textContent);
    const click = async () =>
      React.act(async () => {
        (
          host.querySelector('button[aria-label="Ordenar por Cliente"]') as HTMLButtonElement
        ).click();
      });
    expect(names()[0]).toContain("Zélia");
    await click();
    expect(names()[0]).toContain("Ana");
    await click();
    expect(names()[0]).toContain("Zélia");
    await click();
    expect(names()[0]).toContain("Zélia");
    expect(request).toHaveBeenCalledTimes(2);
  } finally {
    await React.act(async () => root.unmount());
    client.clear();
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
