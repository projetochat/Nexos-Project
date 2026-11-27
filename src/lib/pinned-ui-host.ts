import {
  createModuleHostPilot,
  type PilotModule,
  type SharedPilotRuntime,
} from "./architecture-pilots/module-host";
import { onUnifiedSessionContextBoundary } from "./unified-session-runtime";
import { expectedUiBundleId } from "./ui-bundle-identity";

export type PinnedUiDescriptor = {
  schemaVersion: 1;
  hostAbi: 1;
  hostBundleId: string;
  modules: Array<{
    id: string;
    version: string;
    hostAbi: 1;
    routes: string[];
    artifactId: string;
    entry: string;
  }>;
};
type LoadedUi<T> = {
  loadWorkspace: (
    runtime: SharedPilotRuntime,
    signal: AbortSignal,
    route: string,
  ) => Promise<PilotModule<T>>;
};
/** Prepared browser host; current product routes are kept until their coordinated activation. */
export function createPinnedUiHost<T>(
  descriptor: PinnedUiDescriptor,
  options: {
    runtime: SharedPilotRuntime;
    expectedBundleId?: string;
    subscribeContextBoundary?: (listener: () => void) => () => void;
    isAuthorized: (domain: string, route: string) => boolean;
    importModule?: (url: string) => Promise<LoadedUi<T>>;
  },
) {
  const baked = expectedUiBundleId();
  const expected = baked ?? options.expectedBundleId;
  if (baked && options.expectedBundleId && baked !== options.expectedBundleId)
    throw Error("UI_HOST_RELEASE_MISMATCH");
  if (
    descriptor.schemaVersion !== 1 ||
    descriptor.hostAbi !== 1 ||
    !expected ||
    descriptor.hostBundleId !== expected ||
    !/^[a-f0-9]{64}$/.test(expected)
  )
    throw Error("UI_HOST_RELEASE_MISMATCH");
  const modules = new Map<
    string,
    Omit<Readonly<PinnedUiDescriptor["modules"][number]>, "routes"> & {
      readonly routes: readonly string[];
    }
  >();
  for (const item of descriptor.modules) {
    if (
      !/^[a-z][a-z0-9-]*$/.test(item.id) ||
      modules.has(item.id) ||
      !/^\d+\.\d+\.\d+$/.test(item.version) ||
      item.hostAbi !== 1 ||
      !/^[a-f0-9]{64}$/.test(item.artifactId) ||
      item.entry !== `/modules/${item.id}/${item.artifactId}/workspace.js` ||
      !item.routes.length ||
      new Set(item.routes).size !== item.routes.length ||
      item.routes.some((route) => !route.startsWith("/") || route.startsWith("//"))
    )
      throw Error("INVALID_PINNED_UI_MODULE");
    modules.set(item.id, Object.freeze({ ...item, routes: Object.freeze([...item.routes]) }));
  }
  let active: { dispose(): void } | undefined;
  let unsubscribe: (() => void) | undefined;
  const dispose = () => {
    unsubscribe?.();
    unsubscribe = undefined;
    active?.dispose();
    active = undefined;
  };
  const importModule =
    options.importModule ??
    ((url: string) => import(/* @vite-ignore */ url) as Promise<LoadedUi<T>>);
  return {
    dispose,
    async mount(
      domain: string,
      route: string,
      render: (
        workspace: T,
        scope: { signal: AbortSignal; onCleanup: (work: () => void) => void },
      ) => void,
      onFailure: (error: unknown) => void,
    ) {
      dispose();
      const item = modules.get(domain);
      if (!item || !item.routes.includes(route)) {
        onFailure(Error("UNDECLARED_UI_MODULE_ROUTE"));
        return "failed" as const;
      }
      const ownerKey = options.runtime.session.key();
      const pilot = createModuleHostPilot({
        manifest: {
          schemaVersion: 1,
          id: item.id,
          version: item.version,
          hostAbi: 1,
          routes: [...item.routes],
        },
        allowedRoutes: item.routes,
        runtime: options.runtime,
        isAuthorized: () => options.isAuthorized(domain, route),
        load: async (signal) => {
          const entry = await importModule(item.entry);
          if (signal.aborted || options.runtime.session.key() !== ownerKey)
            throw Error("UI_LOAD_CANCELLED");
          if (!options.isAuthorized(domain, route)) throw Error("MODULE_ACCESS_DENIED");
          return entry.loadWorkspace(options.runtime, signal, route);
        },
        render,
        onFailure,
      });
      active = pilot;
      unsubscribe = (options.subscribeContextBoundary ?? onUnifiedSessionContextBoundary)(dispose);
      return pilot.mount();
    },
  };
}
