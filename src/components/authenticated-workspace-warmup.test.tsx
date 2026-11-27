// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi } from "vitest";
const state = vi.hoisted(() => ({
  hydrated: true,
  pending: false,
  snapshotId: "first",
  user: { id: "user", empresaId: "tenant", roleKey: "operator", permissions: ["departments.read"] },
  load: vi.fn().mockResolvedValue(() => null),
}));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (select: TestSessionSelector) =>
    select({ user: state.user, hydrated: state.hydrated }),
  captureUnifiedSessionRequestGuard: () => () => {},
  moduleSessionQueryKey: () => ["tenant", "user"],
}));
vi.mock("@/hooks/use-tenant-entitlements", () => ({
  useTenantEntitlements: () => ({
    data: state.pending ? undefined : { features: { chat: true } },
    isError: false,
    isPending: state.pending,
  }),
  tenantModules: () => ({ chat: true, tickets: false, telemetry: false, subscriptions: false }),
}));
vi.mock("@/hooks/use-chat-filter-configuration", () => ({
  useChatFilterConfiguration: () => ({ data: { configuration: {} }, isPending: false }),
  useChatContactFilterCatalog: () => ({ isPending: false }),
}));
vi.mock("@/lib/use-connected-messaging-connections", () => ({
  useConnectedMessagingConnections: () => ({ isPending: false }),
}));
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ isPending: false }) }));
vi.mock("@/lib/independent-ui/runtime", () => ({
  currentIndependentUiSnapshot: () => ({
    snapshotId: state.snapshotId,
    modules: {
      directory: { exports: ["Contacts"] },
      chat: { exports: ["Inbox"] },
      control: { exports: ["Control"] },
    },
  }),
  loadIndependentUiExport: state.load,
}));
import { AuthenticatedWorkspaceWarmup } from "./authenticated-workspace-warmup";
import { authorizedWorkspaceCode } from "@/lib/authorized-workspace-code";
it("warms only permitted module code without router preload callbacks", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await React.act(async () => {
      root.render(
        <AuthenticatedWorkspaceWarmup>
          <p>Workspace ready</p>
        </AuthenticatedWorkspaceWarmup>,
      );
    });
    expect(host.textContent).toContain("Workspace ready");
    expect(state.load).toHaveBeenCalledOnce();
    expect(state.load.mock.calls[0][1]).toBe("directory");
  } finally {
    await React.act(() => root.unmount());
  }
});
it("does not load disabled modules or promote tenant settings into Central access", () => {
  const allowed = authorizedWorkspaceCode(
    ["settings.manage", "tickets.read", "telemetry.read", "campaigns.read"],
    { chat: false, tickets: false, telemetry: false },
  );
  expect(allowed.directory).toBe(true);
  expect(allowed.control).toBe(false);
  expect(allowed.tickets).toBe(false);
  expect(allowed.telemetry).toBe(false);
  expect(allowed.campaigns).toBe(false);
});
it("shows workspace immediately even when background code import remains pending", async () => {
  state.snapshotId = "pending";
  state.load.mockImplementationOnce(() => new Promise(() => {}));
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await React.act(async () => {
      root.render(
        <AuthenticatedWorkspaceWarmup>
          <p>Workspace ready</p>
        </AuthenticatedWorkspaceWarmup>,
      );
    });
    expect(host.textContent).toContain("Workspace ready");
  } finally {
    await React.act(() => root.unmount());
    state.load.mockResolvedValue(() => null);
  }
});

it("keeps workspace mounted while hydration and entitlements resolve, without prefetching early", async () => {
  state.hydrated = false;
  state.pending = true;
  state.load.mockClear();
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await React.act(() =>
      root.render(
        <AuthenticatedWorkspaceWarmup>
          <p>Workspace ready</p>
        </AuthenticatedWorkspaceWarmup>,
      ),
    );
    expect(host.textContent).toBe("Workspace ready");
    expect(state.load).not.toHaveBeenCalled();
  } finally {
    await React.act(() => root.unmount());
    state.hydrated = true;
    state.pending = false;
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
