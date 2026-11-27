// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, vi, afterEach } from "vitest";
const state = vi.hoisted(() => ({
  path: "/admin",
  navigate: vi.fn(),
  permissions: ["central.access", "platform.dashboard.read", "platform.tenants.read"],
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
  useNavigate: () => state.navigate,
  useRouterState: ({
    select,
  }: {
    select: (state: { location: { pathname: string } }) => unknown;
  }) => select({ location: { pathname: state.path } }),
}));
vi.mock("@/lib/session", () => ({
  useSession: (
    select: (state: { user: { id: string; roleKey: string; permissions: string[] } }) => unknown,
  ) => select({ user: { id: "root", roleKey: "reader", permissions: state.permissions } }),
}));
vi.mock("./app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div data-shell>{children}</div>,
}));
import { CentralModule } from "./central-module";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let cleanup = async () => {};
let rerender = async () => {};
afterEach(async () => {
  await cleanup();
  state.navigate.mockReset();
});
async function mount() {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  cleanup = async () => {
    await React.act(() => root.unmount());
    host.remove();
  };
  rerender = async () => {
    await React.act(() =>
      root.render(
        <CentralModule>
          <span data-private>Private content</span>
        </CentralModule>,
      ),
    );
  };
  await rerender();
  return host;
}
describe("Central module presentation", () => {
  it("does not redirect navigation leaving Central for an operational page", async () => {
    state.path = "/admin";
    state.permissions = [
      "central.access",
      "platform.dashboard.read",
      "platform.tenants.read",
      "roles.read",
    ];
    await mount();
    state.path = "/perfis";
    await rerender();
    expect(state.navigate).not.toHaveBeenCalled();
    state.path = "/admin/configuracoes";
    await rerender();
    expect(state.navigate).toHaveBeenCalledWith({ to: "/assinaturas/tenants" });
  });
  it("preserves internal navigation inside the operational shell", async () => {
    state.path = "/admin";
    state.permissions = ["central.access", "platform.dashboard.read", "platform.tenants.read"];
    const host = await mount();
    expect(host.querySelector("[data-shell]")).not.toBeNull();
    expect(host.querySelector('[aria-label="Navegação da Central"]')).toBeNull();
    expect(host.querySelector("[data-private]")).not.toBeNull();
    expect(host.querySelector('a[href="/admin/configuracoes"]')).toBeNull();
  });
  it("routes plans-only profiles to their allowed section without rendering dashboard content", async () => {
    state.path = "/admin";
    state.permissions = ["central.access", "platform.plans.read"];
    const host = await mount();
    expect(host.querySelector("[data-private]")).toBeNull();
    expect(state.navigate).toHaveBeenCalledWith({ to: "/assinaturas/produtos" });
  });
  it("does not render private children when the access grant is removed", async () => {
    state.path = "/admin";
    state.permissions = ["platform.tenants.read"];
    const host = await mount();
    expect(host.querySelector("[data-private]")).toBeNull();
  });
});
