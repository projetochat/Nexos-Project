import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  user: { roleKey: "tenant_admin", permissions: ["central.access", "platform.plans.read"] } as {
    roleKey?: string;
    permissions: string[];
  },
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute:
    () =>
    <T,>(options: T) =>
      options,
}));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (selector: TestSessionSelector) => selector({ user: state.user }),
}));
vi.mock("./admin.produtos", () => ({ ProductsPage: () => <div>Existing platform products</div> }));
vi.mock("./assinaturas", () => ({
  OperationalSubscriptionsRoute: () => <div>Existing tenant products</div>,
}));
vi.mock("@/components/central-module", () => ({
  CentralModule: ({
    children,
    authorizationPath,
  }: import("react").ComponentProps<
    typeof import("@/components/central-module").CentralModule
  >) => <section data-permission-path={authorizationPath}>{children}</section>,
}));
import { ProductsRoute } from "./cadastros_.assinaturas-produtos";
it("renders the same correct ProductsPage for the root", () => {
  state.user = { roleKey: "tenant_admin", permissions: ["central.access", "platform.plans.read"] };
  const html = renderToStaticMarkup(<ProductsRoute />);
  expect(html).toContain("Existing platform products");
  expect(html).toContain('data-permission-path="/assinaturas/produtos"');
  expect(html).not.toContain("Existing tenant products");
});
it("preserves other tenants operational catalog", () => {
  state.user = { roleKey: "tenant_admin", permissions: ["subscriptions.products.read"] };
  const html = renderToStaticMarkup(<ProductsRoute />);
  expect(html).toContain("Existing tenant products");
  expect(html).not.toContain("Existing platform products");
});
it("keeps root profiles in the protected surface even without plans.read", () => {
  state.user = { permissions: ["central.access"] };
  const html = renderToStaticMarkup(<ProductsRoute />);
  expect(html).toContain('data-permission-path="/assinaturas/produtos"');
  expect(html).not.toContain("Existing tenant products");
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
