// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createModuleHostPilot, type SharedPilotRuntime } from "./module-host";
import { useSession } from "../session";
const calls = vi.hoisted(() => ({ capabilities: vi.fn(), list: vi.fn(), detail: vi.fn() }));
vi.mock("@/components/admin-shell", () => ({
  AdminContainer: ({ children }: React.PropsWithChildren) => (
    <section data-workspace="control">{children}</section>
  ),
}));
vi.mock("@/modules/control/api", async (original) => ({
  ...(await original<typeof import("@/modules/control/api")>()),
  controlApi: calls,
}));
import { TenantPolicyManager } from "@/modules/control/tenant-policy-manager";
const ControlPage = () => (
  <TenantPolicyManager tenantId="tenant-test" onClose={() => {}} onSaved={async () => {}} />
);
const disposers: (() => Promise<void>)[] = [];
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function runtime(): SharedPilotRuntime {
  let epoch = 0;
  const identity = () => {
    const state = useSession.getState();
    return JSON.stringify([
      state.user?.id,
      state.user?.empresaId,
      state.user?.portalAccessId,
      state.impersonating?.sessionId,
    ]);
  };
  let prior = identity();
  const unsubscribe = useSession.subscribe(() => {
    const next = identity();
    if (next !== prior) {
      epoch++;
      prior = next;
    }
  });
  disposers.push(async () => unsubscribe());
  return {
    react: React,
    router: { name: "synthetic-shared-router" },
    queryClient: {},
    session: { key: () => JSON.stringify([epoch, identity()]) },
  };
}
const manifest = {
  schemaVersion: 1 as const,
  id: "control",
  version: "1.0.0",
  hostAbi: 1 as const,
  routes: ["/admin/controle-tenants"],
};
afterEach(async () => {
  for (const dispose of disposers.splice(0)) await dispose();
  useSession.setState({ user: null });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe("stage-one isolated host contract pilot", () => {
  it("mounts the actual Control page with host session/QueryClient and leaves host intact when unmounted", async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    vi.stubGlobal(
      "fetch",
      vi.fn(() => {
        throw new Error("Unexpected network request in pilot");
      }),
    );
    useSession.getState().loginAs({
      id: "synthetic-actor",
      nome: "Synthetic",
      email: "actor@example.invalid",
      role: "super_admin",
      empresaId: "platform",
      permissions: [],
    });
    calls.capabilities.mockResolvedValue({
      permissions: ["platform.tenants.read"],
      mutationsEnabled: false,
    });
    calls.detail.mockResolvedValue({
      id: "tenant-test",
      name: "Tenant fixture",
      slug: "tenant-fixture",
      status: "ACTIVE",
      root: false,
      migrated: false,
      policy: null,
    });
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    });
    client.setQueryData(["unrelated-module", "synthetic-actor"], { keep: true });
    const shared = runtime();
    shared.queryClient = client;
    const outer = document.createElement("div");
    outer.innerHTML = "<nav data-shell>Host login/navigation</nav><main></main>";
    document.body.append(outer);
    const container = outer.querySelector("main")!;
    const root = createRoot(container);
    const failures = vi.fn();
    const pilot = createModuleHostPilot({
      manifest,
      allowedRoutes: manifest.routes,
      isAuthorized: () => true,
      runtime: shared,
      load: async () => ({
        id: "control",
        version: "1.0.0",
        hostAbi: 1,
        runtime: shared,
        workspace: ControlPage,
      }),
      render(Workspace, scope) {
        scope.onCleanup(() => root.unmount());
        root.render(
          <QueryClientProvider client={client}>
            <Workspace />
          </QueryClientProvider>,
        );
      },
      onFailure: failures,
    });
    disposers.push(async () => {
      await React.act(async () => pilot.dispose());
      client.clear();
      outer.remove();
    });
    await React.act(async () => {
      expect(await pilot.mount()).toBe("mounted");
    });
    await React.act(async () => {
      await new Promise((done) => setTimeout(done, 20));
    });
    expect(calls.capabilities).toHaveBeenCalled();
    expect(
      client.getQueryData([
        "tenant-access-policy",
        "platform",
        "synthetic-actor",
        "tenant-test",
        "capabilities",
      ]),
    ).toBeDefined();
    expect(document.body.textContent).toContain("Tenant fixture");
    expect(useSession.getState().user?.id).toBe("synthetic-actor");
    await React.act(async () => pilot.dispose());
    expect(outer.querySelector("[data-shell]")?.textContent).toBe("Host login/navigation");
    expect(useSession.getState().user?.id).toBe("synthetic-actor");
    expect(failures).not.toHaveBeenCalled();
    expect(client.getQueryData(["unrelated-module", "synthetic-actor"])).toEqual({ keep: true });
  });
  it("contains load failure without clearing the host session or another module cache", async () => {
    useSession.setState({
      user: { id: "actor-a", nome: "A", email: "a@example.invalid", role: "admin" },
    });
    const shared = runtime(),
      failure = vi.fn(),
      render = vi.fn();
    const otherCache = { value: "keep" };
    const pilot = createModuleHostPilot({
      manifest,
      allowedRoutes: manifest.routes,
      isAuthorized: () => true,
      runtime: shared,
      load: async () => {
        throw new Error("Synthetic unavailable bundle");
      },
      render,
      onFailure: failure,
    });
    expect(await pilot.mount()).toBe("failed");
    expect(render).not.toHaveBeenCalled();
    expect(failure).toHaveBeenCalledTimes(1);
    expect(otherCache.value).toBe("keep");
    expect(useSession.getState().user?.id).toBe("actor-a");
  });
  it("discards an old load after the user context changes", async () => {
    useSession.setState({
      user: { id: "actor-a", nome: "A", email: "a@example.invalid", role: "admin" },
    });
    const shared = runtime(),
      pending = deferred<{
        id: string;
        version: string;
        hostAbi: number;
        runtime: SharedPilotRuntime;
        workspace: string;
      }>(),
      render = vi.fn(),
      failure = vi.fn();
    const pilot = createModuleHostPilot({
      manifest,
      allowedRoutes: manifest.routes,
      isAuthorized: () => true,
      runtime: shared,
      load: () => pending.promise,
      render,
      onFailure: failure,
    });
    const mounting = pilot.mount();
    useSession.setState({
      user: { id: "actor-b", nome: "B", email: "b@example.invalid", role: "admin" },
    });
    pending.resolve({
      id: "control",
      version: "1.0.0",
      hostAbi: 1,
      runtime: shared,
      workspace: "old",
    });
    expect(await mounting).toBe("cancelled");
    expect(render).not.toHaveBeenCalled();
    expect(failure).not.toHaveBeenCalled();
    expect(useSession.getState().user?.id).toBe("actor-b");
  });
  it.each(["runtime", "version", "abi"] as const)(
    "rejects incompatible %s before rendering",
    async (kind) => {
      const shared = runtime(),
        render = vi.fn();
      const module = {
        id: "control",
        version: "1.0.0",
        hostAbi: 1,
        runtime: shared,
        workspace: "synthetic",
      };
      if (kind === "runtime") module.runtime = { ...shared };
      if (kind === "version") module.version = "2.0.0";
      if (kind === "abi") module.hostAbi = 2;
      const pilot = createModuleHostPilot({
        manifest,
        allowedRoutes: manifest.routes,
        isAuthorized: () => true,
        runtime: shared,
        load: async () => module,
        render,
        onFailure: vi.fn(),
      });
      expect(await pilot.mount()).toBe("failed");
      expect(render).not.toHaveBeenCalled();
    },
  );
  it("cleans only module-owned resources once when mounting throws", async () => {
    const shared = runtime(),
      cleanup = vi.fn(),
      unrelated = vi.fn();
    const pilot = createModuleHostPilot({
      manifest,
      allowedRoutes: manifest.routes,
      isAuthorized: () => true,
      runtime: shared,
      load: async () => ({
        id: "control",
        version: "1.0.0",
        hostAbi: 1,
        runtime: shared,
        workspace: "x",
      }),
      render(_workspace, scope) {
        scope.onCleanup(cleanup);
        throw new Error("Synthetic mount failure");
      },
      onFailure: vi.fn(),
    });
    expect(await pilot.mount()).toBe("failed");
    pilot.dispose();
    pilot.dispose();
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(unrelated).not.toHaveBeenCalled();
  });
  it("rejects undeclared routes instead of interpreting a router id as a public URL", () => {
    expect(() =>
      createModuleHostPilot({
        manifest: { ...manifest, routes: ["/portal-cliente_/chamados"] },
        allowedRoutes: ["/portal-cliente/chamados"],
        isAuthorized: () => true,
        runtime: runtime(),
        load: async () => {
          throw new Error("must not load");
        },
        render: vi.fn(),
        onFailure: vi.fn(),
      }),
    ).toThrow("INVALID_PILOT_MANIFEST");
  });
});

it("does not revive A after the same identity switches tenant B and returns to A", async () => {
  useSession.setState({
    user: {
      id: "same-user",
      nome: "A",
      email: "a@example.invalid",
      role: "admin",
      empresaId: "tenant-a",
    },
  });
  const shared = runtime(),
    pending = deferred<{
      id: string;
      version: string;
      hostAbi: number;
      runtime: SharedPilotRuntime;
      workspace: string;
    }>(),
    render = vi.fn();
  const pilot = createModuleHostPilot({
    manifest,
    allowedRoutes: manifest.routes,
    isAuthorized: () => true,
    runtime: shared,
    load: () => pending.promise,
    render,
    onFailure: vi.fn(),
  });
  const old = pilot.mount();
  useSession.setState((state) => ({ user: { ...state.user!, empresaId: "tenant-b" } }));
  useSession.setState((state) => ({ user: { ...state.user!, empresaId: "tenant-a" } }));
  pending.resolve({
    id: "control",
    version: "1.0.0",
    hostAbi: 1,
    runtime: shared,
    workspace: "late-a",
  });
  expect(await old).toBe("cancelled");
  expect(render).not.toHaveBeenCalled();
});

it("rejects an unauthorized module before loading, preserving the host", async () => {
  const shared = runtime(),
    load = vi.fn(),
    failure = vi.fn();
  const pilot = createModuleHostPilot({
    manifest,
    allowedRoutes: manifest.routes,
    isAuthorized: () => false,
    runtime: shared,
    load,
    render: vi.fn(),
    onFailure: failure,
  });
  expect(await pilot.mount()).toBe("failed");
  expect(load).not.toHaveBeenCalled();
  expect(failure).toHaveBeenCalledWith(
    expect.objectContaining({ message: "MODULE_ACCESS_DENIED" }),
  );
});
it("uses a host credential generation even when a new login has the same contextual identity", async () => {
  const shared = runtime();
  const baseKey = shared.session.key;
  let credentialGeneration = 1;
  shared.session.key = () => JSON.stringify([baseKey(), credentialGeneration]);
  const pending = deferred<{
      id: string;
      version: string;
      hostAbi: number;
      runtime: SharedPilotRuntime;
      workspace: string;
    }>(),
    render = vi.fn();
  const pilot = createModuleHostPilot({
    manifest,
    allowedRoutes: manifest.routes,
    isAuthorized: () => true,
    runtime: shared,
    load: () => pending.promise,
    render,
    onFailure: vi.fn(),
  });
  const old = pilot.mount();
  credentialGeneration++;
  pending.resolve({
    id: "control",
    version: "1.0.0",
    hostAbi: 1,
    runtime: shared,
    workspace: "late",
  });
  expect(await old).toBe("cancelled");
  expect(render).not.toHaveBeenCalled();
});
it("an old failed load does not clear a newer module flight or its resources", async () => {
  const shared = runtime(),
    first = deferred<{
      id: string;
      version: string;
      hostAbi: number;
      runtime: SharedPilotRuntime;
      workspace: string;
    }>(),
    second = deferred<{
      id: string;
      version: string;
      hostAbi: number;
      runtime: SharedPilotRuntime;
      workspace: string;
    }>(),
    failure = vi.fn(),
    cleanup = vi.fn(),
    render = vi.fn((_workspace: string, scope: { onCleanup: (fn: () => void) => void }) =>
      scope.onCleanup(cleanup),
    );
  let calls = 0;
  const pilot = createModuleHostPilot({
    manifest,
    allowedRoutes: manifest.routes,
    isAuthorized: () => true,
    runtime: shared,
    load: () => (++calls === 1 ? first.promise : second.promise),
    render,
    onFailure: failure,
  });
  const old = pilot.mount(),
    current = pilot.mount();
  second.resolve({
    id: "control",
    version: "1.0.0",
    hostAbi: 1,
    runtime: shared,
    workspace: "current",
  });
  expect(await current).toBe("mounted");
  first.reject(new Error("Old bundle failed"));
  expect(await old).toBe("cancelled");
  expect(failure).not.toHaveBeenCalled();
  expect(cleanup).not.toHaveBeenCalled();
  expect(render).toHaveBeenCalledTimes(1);
  pilot.dispose();
  expect(cleanup).toHaveBeenCalledTimes(1);
});
