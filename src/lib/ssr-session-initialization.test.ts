// @vitest-environment node
import { resolve } from "node:path";
import { createServer } from "vite";
import { expect, it, vi } from "vitest";

it("loads the session entry through Vite SSR without initializing the runtime transport cyclically", async () => {
  const network = vi.fn(() => {
    throw new Error("SSR import must not open a session or call an API");
  });
  vi.stubGlobal("fetch", network);
  const server = await createServer({
    configFile: false,
    root: process.cwd(),
    logLevel: "silent",
    resolve: { alias: { "@": resolve(process.cwd(), "src") } },
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const session = await server.ssrLoadModule("/src/lib/session.ts");
    const api = await server.ssrLoadModule("/src/lib/trixus-api.ts");
    const runtime = await server.ssrLoadModule("/src/lib/unified-session-runtime.ts");
    expect(typeof session.useSession.getState).toBe("function");
    expect(typeof api.apiRequest).toBe("function");
    expect(runtime.unifiedSessionCacheScope()).toBeNull();
    expect(network).not.toHaveBeenCalled();
  } finally {
    await server.close();
    vi.unstubAllGlobals();
  }
}, 20_000);
