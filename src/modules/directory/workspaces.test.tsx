// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { createModuleHostPilot } from "@/lib/architecture-pilots/module-host";
import { useSession } from "@/lib/session";
import { directoryManifest, loadDirectoryWorkspace } from "./workspaces";
const calls = vi.hoisted(() => ({ tags: vi.fn() }));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: React.PropsWithChildren) => <section>{children}</section>,
  PageContainer: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("@/lib/perms", () => ({ useChatPerms: () => ({}) }));
vi.mock("@/lib/trixus-api", async (original) => ({
  ...(await original<typeof import("@/lib/trixus-api")>()),
  crmApi: { listTagsCatalog: calls.tags },
}));
it("mounts the actual tags workspace with the host runtime and disposes only its view", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  client.setQueryData(["other-module"], { preserved: true });
  const state = useSession.getState();
  useSession.setState({
    user: {
      id: "synthetic",
      nome: "Fixture",
      email: "fixture@example.invalid",
      role: "admin",
      empresaId: "tenant",
      permissions: ["chat.tags.read"],
    } as never,
  });
  calls.tags.mockResolvedValue([]);
  const host = document.createElement("div");
  host.innerHTML = "<nav>Shell</nav><main></main>";
  document.body.append(host);
  const root = createRoot(host.querySelector("main")!);
  const runtime = {
    react: React,
    router: {},
    queryClient: client,
    session: { key: () => "synthetic-context-generation" },
  };
  const failure = vi.fn();
  const pilot = createModuleHostPilot({
    manifest: directoryManifest,
    allowedRoutes: directoryManifest.routes,
    isAuthorized: () => true,
    runtime,
    load: (signal) => loadDirectoryWorkspace("/chat/etiquetas", runtime, signal),
    render(Workspace, scope) {
      scope.onCleanup(() => root.unmount());
      root.render(
        <QueryClientProvider client={client}>
          <Workspace />
        </QueryClientProvider>,
      );
    },
    onFailure: failure,
  });
  try {
    await React.act(async () => {
      expect(await pilot.mount()).toBe("mounted");
    });
    await React.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(calls.tags).toHaveBeenCalled();
    expect(host.textContent).toContain("Etiquetas");
    expect(failure).not.toHaveBeenCalled();
    await React.act(async () => pilot.dispose());
    expect(host.querySelector("main")!.textContent).toBe("");
    expect(host.querySelector("nav")!.textContent).toBe("Shell");
    expect(client.getQueryData(["other-module"])).toEqual({ preserved: true });
    expect(useSession.getState().user?.id).toBe("synthetic");
    await expect(
      loadDirectoryWorkspace("/admin", runtime, new AbortController().signal),
    ).rejects.toThrow("DIRECTORY_ROUTE_NOT_DECLARED");
    const aborted = new AbortController();
    aborted.abort();
    await expect(loadDirectoryWorkspace("/chat/etiquetas", runtime, aborted.signal)).rejects.toThrow(
      "DIRECTORY_LOAD_CANCELLED",
    );
  } finally {
    await React.act(async () => pilot.dispose());
    client.clear();
    host.remove();
    useSession.setState(state);
  }
});
