import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  user: {
    id: "u",
    empresaId: "t",
    roleKey: "tenant_admin",
    permissions: ["settings.manage", "chat.configure"],
  },
  features: { chat: true, tickets: false, telemetry: false, subscriptions: false },
  pending: false,
  error: false,
}));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (select: TestSessionSelector) => select({ user: state.user }),
}));
vi.mock("@/hooks/use-tenant-entitlements", () => ({
  tenantModules: <T,>(features: T) => features,
  useTenantEntitlements: () => ({
    data: { features: state.features },
    isPending: state.pending,
    isError: state.error,
  }),
}));
vi.mock("./general-settings-restore", () => ({
  GeneralSettingsRestore: ({
    scope,
    disabled,
  }: import("react").ComponentProps<
    typeof import("@/components/general-settings-restore").GeneralSettingsRestore
  >) => (
    <button data-scope={scope} disabled={disabled}>
      Restaurar
    </button>
  ),
}));
import { ModuleSettingsRestore } from "./module-settings-restore";
beforeEach(() => {
  state.user.roleKey = "tenant_admin";
  state.user.permissions = ["settings.manage", "chat.configure"];
  state.pending = false;
  state.error = false;
});
it("passes the selected licensed module scope", () =>
  expect(renderToStaticMarkup(<ModuleSettingsRestore scope="chat" />)).toContain(
    'data-scope="chat"',
  ));
it("hides unlicensed modules", () =>
  expect(renderToStaticMarkup(<ModuleSettingsRestore scope="tickets" />)).toBe(""));
it("requires settings permission", () => {
  state.user.permissions = [];
  expect(renderToStaticMarkup(<ModuleSettingsRestore scope="general" />)).toBe("");
});
it("excludes portal sessions", () => {
  state.user.roleKey = "customer_portal";
  expect(renderToStaticMarkup(<ModuleSettingsRestore scope="general" />)).toBe("");
});
it("disables restore while entitlements are pending", () => {
  state.pending = true;
  expect(renderToStaticMarkup(<ModuleSettingsRestore scope="general" />)).toContain("disabled");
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
