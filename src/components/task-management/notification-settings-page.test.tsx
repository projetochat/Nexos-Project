// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { it, expect, vi } from "vitest";
const state = vi.hoisted(() => ({
  user: {
    id: "user",
    empresaId: "tenant-a",
    roleId: "role",
    roleKey: "tenant_admin",
    permissions: ["chat.configure"],
  },
}));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (select: TestSessionSelector) => select({ user: state.user }),
}));
vi.mock("./task-settings-panel", () => ({
  TaskSettingsPanel: ({
    settings,
  }: import("react").ComponentProps<
    typeof import("@/components/task-management/task-settings-panel").TaskSettingsPanel
  >) => {
    const [draft] = React.useState(settings.timezone);
    return <p>{draft}</p>;
  },
}));
vi.mock("@/lib/task-management", () => ({
  taskManagementApi: { settings: vi.fn(), smtp: vi.fn(), capabilities: vi.fn() },
}));
import { NotificationSettingsPage } from "./notification-settings-page";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
it("discards the old settings draft even when the next tenant is already cached", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  for (const [tenant, timezone] of [
    ["tenant-a", "America/Sao_Paulo"],
    ["tenant-b", "UTC"],
  ]) {
    const base = [
      "trixus",
      "notification-settings",
      tenant,
      "user",
      [...state.user.permissions].sort().join(","),
    ];
    client.setQueryData([...base, "settings"], { timezone });
    client.setQueryData([...base, "smtp"], []);
    client.setQueryData([...base, "capabilities"], { enabled: true });
  }
  const host = document.createElement("div"),
    root = createRoot(host);
  const view = () => (
    <QueryClientProvider client={client}>
      <NotificationSettingsPage />
    </QueryClientProvider>
  );
  try {
    await React.act(() => root.render(view()));
    expect(host.textContent).toContain("America/Sao_Paulo");
    state.user = { ...state.user, empresaId: "tenant-b" };
    await React.act(() => root.render(view()));
    expect(host.textContent).toBe("UTC");
  } finally {
    await React.act(() => root.unmount());
    client.clear();
    state.user = { ...state.user, empresaId: "tenant-a" };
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
