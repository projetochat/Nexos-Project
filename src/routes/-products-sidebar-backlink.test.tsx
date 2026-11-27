import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ inSidebar: true }));
vi.mock("@/hooks/use-app-shell-navigation", () => ({
  useRegistrationBackLink: () => !state.inSidebar,
}));
vi.mock("@/components/admin-shell", () => ({
  AdminContainer: ({ children }: import("react").PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("@/hooks/use-platform-capabilities", () => ({
  usePlatformCapabilities: () => ({ can: () => true }),
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  redirect: vi.fn(),
  Link: ({ to, children, ...props }: import("react").ComponentProps<"a"> & { to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));
import { ProductsPage } from "./admin.produtos";
it("hides Todos os cadastros when Products is in the effective sidebar", () => {
  state.inSidebar = true;
  expect(renderToStaticMarkup(<ProductsPage />)).not.toContain("Todos os cadastros");
});
it("preserves the return link when Products is absent from the effective sidebar", () => {
  state.inSidebar = false;
  expect(renderToStaticMarkup(<ProductsPage />)).toContain("Todos os cadastros");
});
