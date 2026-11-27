import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  groups: [] as ReadonlyArray<
    (typeof import("@/lib/registration-catalog").REGISTRATION_GROUPS)[number]
  >,
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: import("react").PropsWithChildren) => <main>{children}</main>,
  PageContainer: ({ children }: import("react").PropsWithChildren) => <div>{children}</div>,
  useRegistrationGroupsWithMenuFallback: () => state.groups,
}));
vi.mock("@/hooks/use-app-shell-navigation", () => ({
  useRegistrationGroupsWithMenuFallback: () => state.groups,
}));
vi.mock("@/hooks/use-tenant-entitlements", () => ({
  useTenantEntitlements: () => ({ isError: false }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, ...props }: import("react").ComponentProps<"a"> & { to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));
import { RegistrationsPage } from "./registrations-page";
import { REGISTRATION_GROUPS } from "@/lib/registration-catalog";
it("renders all current registration icons including subscription plans", () => {
  state.groups = REGISTRATION_GROUPS;
  const html = renderToStaticMarkup(<RegistrationsPage />);
  expect(html).toContain("lucide-clipboard-pen");
  expect(html).toContain("Planos");
  expect(html).toContain("/cadastros/assinaturas-planos");
});
it("keeps a registration and its link available when an icon is unknown", () => {
  state.groups = [
    {
      id: "future",
      title: "Futuro",
      description: "Cadastro futuro",
      icon: "unknown",
      entries: [
        {
          to: "/future",
          title: "Cadastro futuro",
          description: "Registro futuro",
          permissions: [],
          icon: "unknown",
        },
      ],
    },
  ];
  const html = renderToStaticMarkup(<RegistrationsPage />);
  expect(html).toContain("Cadastro futuro");
  expect(html).toContain('href="/future"');
  expect(html).toContain("lucide-database");
});
