import type { PilotManifest, SharedPilotRuntime } from "@/lib/architecture-pilots/module-host";
export const controlManifest: PilotManifest = {
  schemaVersion: 1,
  id: "control",
  version: "1.0.0",
  hostAbi: 1,
  routes: ["/admin/controle-tenants"],
};
export async function loadControlWorkspace(runtime: SharedPilotRuntime, signal: AbortSignal) {
  if (signal.aborted) throw Error("CONTROL_LOAD_CANCELLED");
  const { ControlPage } = await import("./page");
  if (signal.aborted) throw Error("CONTROL_LOAD_CANCELLED");
  return { id: "control", version: "1.0.0", hostAbi: 1, runtime, workspace: ControlPage };
}
