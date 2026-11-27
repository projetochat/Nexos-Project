import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  access: {
    pending: false,
    allowed: true,
    user: { permissions: ["telemetry.read", "contacts.read"] },
  },
  shared: vi.fn(),
}));
vi.mock("./access", () => ({ useTelemetryAccess: () => state.access }));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  PageContainer: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("@/components/ui-kit", () => ({
  Card: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("@/modules/directory/customers", () => ({
  ClientesPage: (props: unknown) => {
    state.shared(props);
    return <div>Cadastro compartilhado de Clientes</div>;
  },
}));
import { TelemetryCustomers } from "./customers";
import { isIndependentRegistrationRoute } from "@/lib/registration-catalog";
import { canAccessTenantRoute } from "@/lib/session";

beforeEach(() => {
  state.shared.mockClear();
  state.access = {
    pending: false,
    allowed: true,
    user: { permissions: ["telemetry.read", "contacts.read"] },
  };
});
it("renders the shared registry in place and forwards the selected customer", () => {
  const html = renderToStaticMarkup(<TelemetryCustomers selectedCustomerId="customer-selected" />);
  expect(html).toContain("Cadastro compartilhado de Clientes");
  expect(html).not.toContain("Clientes monitorados");
  expect(html).not.toContain("Cadastro de Clientes</");
  expect(state.shared).toHaveBeenCalledWith({ selectedCustomerId: "customer-selected" });
});
it.each(["pending", "telemetry", "customers"])(
  "does not mount the shared registry before %s access is established",
  (reason) => {
    if (reason === "pending") state.access.pending = true;
    if (reason === "telemetry") state.access.allowed = false;
    if (reason === "customers") state.access.user.permissions = ["telemetry.read"];
    renderToStaticMarkup(<TelemetryCustomers />);
    expect(state.shared).not.toHaveBeenCalled();
  },
);
it("requires the shared customer permission and the licensed Telemetry module in navigation", () => {
  const both = ["contacts.read", "telemetry.read"];
  expect(canAccessTenantRoute("/telemetria/clientes", both, { telemetry: true })).toBe(true);
  expect(
    canAccessTenantRoute("/telemetria/clientes", ["telemetry.read"], { telemetry: true }),
  ).toBe(false);
  expect(canAccessTenantRoute("/telemetria/clientes", ["contacts.read"], { telemetry: true })).toBe(
    false,
  );
  expect(canAccessTenantRoute("/telemetria/clientes", both, { telemetry: false })).toBe(false);
  expect(canAccessTenantRoute("/cadastros/clientes", ["contacts.read"], { telemetry: false })).toBe(
    true,
  );
});

it("keeps only the shared customer screen independent of the Chat wizard", () => {
  expect(isIndependentRegistrationRoute("/telemetria/clientes?customerId=selected")).toBe(true);
  expect(isIndependentRegistrationRoute("/telemetria/integracoes")).toBe(false);
  expect(isIndependentRegistrationRoute("/telemetria/clientes-extra")).toBe(false);
});
