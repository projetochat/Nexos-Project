import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  user: { roleKey: "agent", permissions: ["contacts.read"] } as {
    roleKey?: string;
    permissions: string[];
  },
  pending: false,
  error: false,
  modules: { tickets: true, subscriptions: true },
}));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (selector: TestSessionSelector) => selector({ user: state.user }),
}));
vi.mock("@/hooks/use-tenant-entitlements", () => ({
  useTenantEntitlements: () => ({
    data: { features: state.modules },
    isPending: state.pending,
    isError: state.error,
  }),
  tenantModules: () => state.modules,
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: import("react").PropsWithChildren) => <div>{children}</div>,
  PageContainer: ({ children }: import("react").PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("@/modules/directory/customers", () => ({
  ClientesPage: ({
    selectedCustomerId,
    ticketTabs,
  }: import("react").ComponentProps<
    typeof import("@/modules/directory/customers").ClientesPage
  >) => (
    <div data-customer={selectedCustomerId} data-ticket-tabs={String(ticketTabs)}>
      Shared customer registry
    </div>
  ),
}));
import { ModuleCustomers } from "./module-customers";
it.each(["tickets", "subscriptions"] as const)(
  "uses the same registry and selected record in %s",
  (module) => {
    state.user = { roleKey: "agent", permissions: ["contacts.read"] };
    state.pending = false;
    state.modules = { tickets: true, subscriptions: true };
    const html = renderToStaticMarkup(
      <ModuleCustomers module={module} selectedCustomerId="customer-id" />,
    );
    expect(html).toContain("Shared customer registry");
    expect(html).toContain('data-customer="customer-id"');
    expect(html).toContain('data-ticket-tabs="' + String(module === "tickets") + '"');
  },
);
it("does not mount the registry before authorization and license loading", () => {
  state.pending = true;
  expect(renderToStaticMarkup(<ModuleCustomers module="tickets" />)).not.toContain(
    "Shared customer registry",
  );
  state.pending = false;
  state.user = { permissions: [] };
  expect(renderToStaticMarkup(<ModuleCustomers module="tickets" />)).not.toContain(
    "Shared customer registry",
  );
  state.user = { permissions: ["contacts.read"] };
  state.modules.tickets = false;
  expect(renderToStaticMarkup(<ModuleCustomers module="tickets" />)).not.toContain(
    "Shared customer registry",
  );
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
