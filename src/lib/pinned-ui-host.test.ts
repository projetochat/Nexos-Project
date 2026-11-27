import { expect, it, vi } from "vitest";
import { createPinnedUiHost, type PinnedUiDescriptor } from "./pinned-ui-host";

const fixture = () => {
  const descriptor: PinnedUiDescriptor = {
    schemaVersion: 1,
    hostAbi: 1,
    hostBundleId: "a".repeat(64),
    modules: [
      {
        id: "tickets",
        version: "1.0.0",
        hostAbi: 1,
        routes: ["/chamados"],
        artifactId: "b".repeat(64),
        entry: `/modules/tickets/${"b".repeat(64)}/workspace.js`,
      },
    ],
  };
  let key = "tenant-a-generation-1";
  const runtime = { react: {}, router: {}, queryClient: {}, session: { key: () => key } };
  return {
    descriptor,
    runtime,
    setKey: (value: string) => {
      key = value;
    },
  };
};
it("pins the original artifact/route and keeps host runtime ownership", async () => {
  const f = fixture(),
    render = vi.fn(),
    failure = vi.fn();
  const load = vi.fn(async () => ({
    loadWorkspace: async () => ({
      id: "tickets",
      version: "1.0.0",
      hostAbi: 1,
      runtime: f.runtime,
      workspace: "actual",
    }),
  }));
  const host = createPinnedUiHost(f.descriptor, {
    expectedBundleId: "a".repeat(64),
    runtime: f.runtime,
    isAuthorized: () => true,
    importModule: load,
  });
  f.descriptor.modules[0].entry = "/latest.js";
  f.descriptor.modules[0].routes.push("/not-approved");
  expect(await host.mount("tickets", "/chamados", render, failure)).toBe("mounted");
  expect(load).toHaveBeenCalledWith(`/modules/tickets/${"b".repeat(64)}/workspace.js`);
  expect(render.mock.calls[0][0]).toBe("actual");
  expect(await host.mount("tickets", "/not-approved", render, failure)).toBe("failed");
  expect(load).toHaveBeenCalledTimes(1);
});
it("blocks direct URL import before authorization and discards a late result from an old session", async () => {
  const f = fixture(),
    load = vi.fn(),
    render = vi.fn(),
    failure = vi.fn();
  const denied = createPinnedUiHost(f.descriptor, {
    expectedBundleId: "a".repeat(64),
    runtime: f.runtime,
    isAuthorized: () => false,
    importModule: load,
  });
  expect(await denied.mount("tickets", "/chamados", render, failure)).toBe("failed");
  expect(load).not.toHaveBeenCalled();
  let resolve!: (value: Awaited<ReturnType<typeof load>>) => void;
  load.mockImplementation(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const host = createPinnedUiHost(f.descriptor, {
    expectedBundleId: "a".repeat(64),
    runtime: f.runtime,
    isAuthorized: () => true,
    importModule: load,
  });
  const pending = host.mount("tickets", "/chamados", render, failure);
  f.setKey("tenant-b-generation-2");
  resolve({
    loadWorkspace: async () => ({
      id: "tickets",
      version: "1.0.0",
      hostAbi: 1,
      runtime: f.runtime,
      workspace: "late",
    }),
  });
  expect(await pending).toBe("cancelled");
  expect(render).not.toHaveBeenCalled();
});
it("contains incompatible module failure and aborts/cleans owned resources without replacing host state", async () => {
  const f = fixture(),
    cleanup = vi.fn(),
    failure = vi.fn();
  let scope: AbortSignal | undefined;
  const host = createPinnedUiHost(f.descriptor, {
    expectedBundleId: "a".repeat(64),
    runtime: f.runtime,
    isAuthorized: () => true,
    importModule: async () => ({
      loadWorkspace: async () => ({
        id: "tickets",
        version: "1.0.0",
        hostAbi: 1,
        runtime: f.runtime,
        workspace: "actual",
      }),
    }),
  });
  expect(
    await host.mount(
      "tickets",
      "/chamados",
      (_view, owned) => {
        scope = owned.signal;
        owned.onCleanup(cleanup);
      },
      failure,
    ),
  ).toBe("mounted");
  host.dispose();
  expect(scope?.aborted).toBe(true);
  expect(cleanup).toHaveBeenCalledOnce();
  expect(f.runtime.session.key()).toBe("tenant-a-generation-1");
  expect(() =>
    createPinnedUiHost(f.descriptor, {
      expectedBundleId: "c".repeat(64),
      runtime: f.runtime,
      isAuthorized: () => true,
    }),
  ).toThrow("RELEASE_MISMATCH");
});

it("disposes mounted resources at every context boundary, including A to B to A", async () => {
  const f = fixture(),
    cleanup = vi.fn();
  let listener: (() => void) | undefined;
  let signal: AbortSignal | undefined;
  const host = createPinnedUiHost(f.descriptor, {
    expectedBundleId: "a".repeat(64),
    runtime: f.runtime,
    isAuthorized: () => true,
    subscribeContextBoundary: (fn) => {
      listener = fn;
      return () => {
        listener = undefined;
      };
    },
    importModule: async () => ({
      loadWorkspace: async () => ({
        id: "tickets",
        version: "1.0.0",
        hostAbi: 1,
        runtime: f.runtime,
        workspace: "actual",
      }),
    }),
  });
  for (const key of ["tenant-b-generation-2", "tenant-a-generation-3", "tenant-a-generation-4"]) {
    expect(
      await host.mount(
        "tickets",
        "/chamados",
        (_view, scope) => {
          signal = scope.signal;
          scope.onCleanup(cleanup);
        },
        vi.fn(),
      ),
    ).toBe("mounted");
    f.setKey(key);
    listener?.();
    expect(signal?.aborted).toBe(true);
    expect(listener).toBeUndefined();
  }
  expect(cleanup).toHaveBeenCalledTimes(3);
});
