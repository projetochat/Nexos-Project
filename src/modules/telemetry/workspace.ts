import type { PilotManifest, SharedPilotRuntime } from "@/lib/architecture-pilots/module-host";
export const telemetryManifest: PilotManifest = {
  schemaVersion: 1,
  id: "telemetry",
  version: "0.1.1",
  hostAbi: 1,
  routes: ["/telemetria"],
};
export async function loadTelemetryWorkspace(runtime: SharedPilotRuntime, signal: AbortSignal) {
  if (signal.aborted) throw Error("TELEMETRY_LOAD_CANCELLED");
  const { TelemetryPage } = await import("./page");
  if (signal.aborted) throw Error("TELEMETRY_LOAD_CANCELLED");
  return { id: "telemetry", version: "0.1.1", hostAbi: 1, runtime, workspace: TelemetryPage };
}
