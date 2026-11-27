import type { PilotManifest, SharedPilotRuntime } from "@/lib/architecture-pilots/module-host";

/** Prepared entry only; the current route registration and shared shell remain authoritative. */
export const directoryManifest: PilotManifest = {
  schemaVersion: 1,
  id: "directory",
  version: "1.0.0",
  hostAbi: 1,
  routes: ["/contatos", "/cadastros/clientes", "/chat/etiquetas", "/departamentos"],
};
export async function loadDirectoryWorkspace(
  route: string,
  runtime: SharedPilotRuntime,
  signal: AbortSignal,
) {
  if (signal.aborted) throw new Error("DIRECTORY_LOAD_CANCELLED");
  const workspace = await (() => {
    switch (route) {
      case "/contatos":
        return import("./contacts").then((m) => m.ContatosPage);
      case "/cadastros/clientes":
        return import("./customers-workspace").then((m) => m.CustomersWorkspace);
      case "/chat/etiquetas":
        return import("./tags").then((m) => m.Page);
      case "/departamentos":
        return import("./departments").then((m) => m.Page);
      default:
        throw new Error("DIRECTORY_ROUTE_NOT_DECLARED");
    }
  })();
  if (signal.aborted) throw new Error("DIRECTORY_LOAD_CANCELLED");
  return {
    id: directoryManifest.id,
    version: directoryManifest.version,
    hostAbi: 1,
    runtime,
    workspace,
  };
}
