// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi, afterEach } from "vitest";
const state = vi.hoisted(() => ({
  path: "/admin",
  permissions: ["central.access"],
  role: "admin",
  roleKey: "tenant_admin",
}));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  useRouterState: ({
    select,
  }: {
    select: (state: { location: { pathname: string; search: Record<string, unknown> } }) => unknown;
  }) => select({ location: { pathname: state.path, search: {} } }),
}));
vi.mock("@/lib/session", () => ({
  useSession: (
    select: (state: {
      user: { id: string; empresaId: string; role: string; roleKey: string; permissions: string[] };
    }) => unknown,
  ) =>
    select({
      user: {
        id: "root",
        empresaId: "root",
        role: state.role,
        roleKey: state.roleKey,
        permissions: state.permissions,
      },
    }),
  signOut: vi.fn(),
}));
vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<typeof import("@tanstack/react-query")>()),
  useQuery: () => ({
    isPending: false,
    isSuccess: true,
    isError: false,
    data: {
      features: { chat: true, tickets: true, telemetry: true, subscriptions: true },
      required: true,
      status: "pending",
      canManage: false,
      version: 1,
      progress: { currentStep: 1, maxCompletedStep: 0, totalSteps: 8 },
      message: "Configuração pendente",
    },
    refetch: vi.fn(),
  }),
}));
vi.mock("@/lib/realtime/client", () => ({ resumeRealtimeAfterOnboarding: vi.fn() }));
import { TenantOnboardingBoundary } from "./tenant-onboarding-boundary";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let cleanup = async () => {};
afterEach(async () => cleanup());
async function mount() {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  cleanup = async () => {
    await React.act(() => root.unmount());
    host.remove();
  };
  await React.act(() =>
    root.render(
      <TenantOnboardingBoundary>
        <span data-central>Central content</span>
      </TenantOnboardingBoundary>,
    ),
  );
  return host;
}
it("keeps Central available while Chat setup is pending without completing onboarding", async () => {
  state.path = "/admin";
  state.permissions = ["central.access"];
  state.role = "admin";
  state.roleKey = "tenant_admin";
  const host = await mount();
  expect(host.querySelector("[data-central]")).not.toBeNull();
  expect(host.textContent).not.toContain("Configuração pendente");
});
it("does not extend the Central exception to Chat", async () => {
  state.path = "/inbox";
  state.permissions = ["central.access"];
  state.role = "operator";
  state.roleKey = "custom";
  const host = await mount();
  expect(host.querySelector("[data-central]")).toBeNull();
  expect(host.textContent).toContain("Configuração pendente");
});
it("does not grant the exception without Central access", async () => {
  state.path = "/admin";
  state.permissions = [];
  state.role = "operator";
  state.roleKey = "custom";
  const host = await mount();
  expect(host.querySelector("[data-central]")).toBeNull();
});

it("opens the first root Admin dashboard without requiring the Chat wizard", async () => {
  state.path = "/";
  state.permissions = ["central.access", "platform.dashboard.read", "dashboard.read"];
  const host = await mount();
  expect(host.querySelector("[data-central]")).not.toBeNull();
});
it("does not block a first Tickets dashboard with the Chat wizard", async () => {
  state.path = "/";
  state.permissions = ["tickets.dashboard.read"];
  const host = await mount();
  expect(host.querySelector("[data-central]")).not.toBeNull();
});
it("preserves the Chat wizard when Chat is the first accessible dashboard", async () => {
  state.path = "/";
  state.permissions = ["dashboard.read"];
  const host = await mount();
  expect(host.querySelector("[data-central]")).toBeNull();
  expect(host.textContent).toContain("Configuração pendente");
});
