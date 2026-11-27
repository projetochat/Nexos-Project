/** Experimental stage-one contract. Not registered in application routes or startup. */
export type PilotManifest = {
  schemaVersion: 1;
  id: string;
  version: string;
  hostAbi: 1;
  routes: string[];
};
export type SharedPilotRuntime = {
  react: object;
  router: object;
  queryClient: object;
  /** Host-owned opaque key must include session generation, tenant, portal binding and context. */
  session: { key: () => string | null };
};
export type PilotModule<T> = {
  id: string;
  version: string;
  hostAbi: number;
  runtime: SharedPilotRuntime;
  workspace: T;
};
export function createModuleHostPilot<T>(options: {
  manifest: PilotManifest;
  allowedRoutes: readonly string[];
  isAuthorized: () => boolean;
  runtime: SharedPilotRuntime;
  load: (signal: AbortSignal) => Promise<PilotModule<T>>;
  render: (
    workspace: T,
    scope: { signal: AbortSignal; onCleanup: (work: () => void) => void },
  ) => void;
  onFailure: (error: unknown) => void;
}) {
  const manifest = Object.freeze({
    ...options.manifest,
    routes: Object.freeze([...options.manifest.routes]),
  });
  if (
    manifest.schemaVersion !== 1 ||
    manifest.hostAbi !== 1 ||
    !/^[a-z][a-z0-9-]*$/.test(manifest.id) ||
    !/^\d+\.\d+\.\d+$/.test(manifest.version) ||
    !manifest.routes.length ||
    new Set(manifest.routes).size !== manifest.routes.length ||
    manifest.routes.some((route) => !options.allowedRoutes.includes(route))
  ) {
    throw new Error("INVALID_PILOT_MANIFEST");
  }
  let generation = 0;
  let active: { controller: AbortController; cleanup: (() => void)[] } | null = null;
  function dispose() {
    generation += 1;
    const prior = active;
    active = null;
    if (!prior) return;
    prior.controller.abort();
    for (const work of prior.cleanup.reverse()) {
      try {
        work();
      } catch {
        /* A failed module cleanup must not stop other owned cleanup. */
      }
    }
  }
  async function mount(): Promise<"mounted" | "cancelled" | "failed"> {
    dispose();
    const started = generation;
    const context = options.runtime.session.key();
    const scope = { controller: new AbortController(), cleanup: [] as (() => void)[] };
    active = scope;
    const current = () =>
      generation === started && active === scope && options.runtime.session.key() === context;
    try {
      if (!options.isAuthorized()) throw new Error("MODULE_ACCESS_DENIED");
      const module = await options.load(scope.controller.signal);
      if (!current()) {
        if (active === scope) dispose();
        return "cancelled";
      }
      if (!options.isAuthorized()) throw new Error("MODULE_ACCESS_DENIED");
      if (
        module.id !== manifest.id ||
        module.version !== manifest.version ||
        module.hostAbi !== manifest.hostAbi ||
        module.runtime !== options.runtime ||
        module.runtime.react !== options.runtime.react ||
        module.runtime.router !== options.runtime.router ||
        module.runtime.queryClient !== options.runtime.queryClient ||
        module.runtime.session !== options.runtime.session
      )
        throw new Error("INCOMPATIBLE_PILOT_MODULE");
      options.render(module.workspace, {
        signal: scope.controller.signal,
        onCleanup(work) {
          scope.cleanup.push(work);
        },
      });
      if (!current()) {
        if (active === scope) dispose();
        return "cancelled";
      }
      return "mounted";
    } catch (error) {
      if (!current()) {
        if (active === scope) dispose();
        return "cancelled";
      }
      dispose();
      options.onFailure(error);
      return "failed";
    }
  }
  return { mount, dispose };
}
