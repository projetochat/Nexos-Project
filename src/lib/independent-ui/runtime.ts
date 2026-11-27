import { expectedUiBundleId } from "../ui-bundle-identity";

export type IndependentUiSnapshot = {
  schemaVersion: 1;
  snapshotId: string;
  hostBundleId: string;
  modules: Record<
    string,
    { artifactId: string; version: string; exports: string[]; stylesheets: string[] }
  >;
};
type ImportedUi = Record<string, unknown>;
let serverRuntime:
  | {
      current(): IndependentUiSnapshot;
      load(snapshot: IndependentUiSnapshot, domain: string): Promise<ImportedUi>;
    }
  | undefined;
let browserSnapshot: IndependentUiSnapshot | undefined;
const browserImports = new Map<string, Promise<ImportedUi>>();
const hash = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

export function validateIndependentUiSnapshot(value: unknown): IndependentUiSnapshot {
  if (!value || typeof value !== "object") throw Error("UI_SNAPSHOT_REQUIRED");
  const snapshot = value as IndependentUiSnapshot;
  if (
    snapshot.schemaVersion !== 1 ||
    !hash(snapshot.snapshotId) ||
    !hash(snapshot.hostBundleId) ||
    snapshot.hostBundleId !== expectedUiBundleId() ||
    !snapshot.modules ||
    typeof snapshot.modules !== "object" ||
    Array.isArray(snapshot.modules)
  )
    throw Error("UI_HOST_RELEASE_MISMATCH");
  for (const [domain, item] of Object.entries(snapshot.modules)) {
    if (
      !/^[a-z][a-z0-9-]*$/.test(domain) ||
      !item ||
      !hash(item.artifactId) ||
      !/^\d+\.\d+\.\d+$/.test(item.version) ||
      !Array.isArray(item.exports) ||
      new Set(item.exports).size !== item.exports.length ||
      item.exports.some((name) => !/^ui_[A-Za-z0-9_]+$/.test(name)) ||
      !Array.isArray(item.stylesheets) ||
      item.stylesheets.some((path) => !/^[A-Za-z0-9_./-]+\.css$/.test(path) || path.includes(".."))
    )
      throw Error("INVALID_PINNED_UI_MODULE");
  }
  return snapshot;
}

/** Installs process-wide functions only; their current() value is request-local on the server. */
export function configureIndependentUiServer(runtime: NonNullable<typeof serverRuntime>) {
  if (typeof window !== "undefined" || serverRuntime) throw Error("UI_SERVER_RUNTIME_REINSTALL");
  serverRuntime = runtime;
}

export function currentIndependentUiSnapshot(): IndependentUiSnapshot {
  if (typeof window === "undefined") {
    if (!serverRuntime) throw Error("UI_SSR_RUNTIME_REQUIRED");
    return serverRuntime.current();
  }
  if (!browserSnapshot) {
    const element = document.getElementById("trixus-ui-snapshot");
    if (!element?.textContent) throw Error("UI_SNAPSHOT_REQUIRED");
    browserSnapshot = validateIndependentUiSnapshot(JSON.parse(element.textContent));
  }
  return browserSnapshot;
}

export async function loadIndependentUiExport(
  snapshot: IndependentUiSnapshot,
  domain: string,
  name: string,
) {
  const item = snapshot.modules[domain];
  if (!item?.exports.includes(name)) throw Error("UNDECLARED_UI_COMPONENT_EXPORT");
  let module: ImportedUi;
  if (typeof window === "undefined") {
    if (!serverRuntime) throw Error("UI_SSR_RUNTIME_REQUIRED");
    module = await serverRuntime.load(snapshot, domain);
  } else {
    const url = `/modules/${domain}/${item.artifactId}/workspace.js`;
    let pending = browserImports.get(url);
    if (!pending) {
      pending = import(/* @vite-ignore */ url).catch((error) => {
        browserImports.delete(url);
        throw Object.assign(new Error("UI_MODULE_IMPORT_FAILED", { cause: error }), {
          requiresUiDocumentReload: true,
        });
      });
      browserImports.set(url, pending);
    }
    module = await pending;
  }
  if (!Object.hasOwn(module, name)) throw Error("UI_COMPONENT_EXPORT_MISSING");
  const component = module[name];
  if (
    typeof component !== "function" &&
    !(component && typeof component === "object" && "$$typeof" in component)
  )
    throw Error("UI_COMPONENT_EXPORT_INVALID");
  return component;
}
