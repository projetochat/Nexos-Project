import type { PilotManifest, SharedPilotRuntime } from "@/lib/architecture-pilots/module-host";
export const campaignsManifest: PilotManifest = {
  schemaVersion: 1,
  id: "campaigns",
  version: "1.0.0",
  hostAbi: 1,
  routes: ["/chat/campanhas"],
};
export async function loadCampaignsWorkspace(runtime: SharedPilotRuntime, signal: AbortSignal) {
  if (signal.aborted) throw Error("CAMPAIGNS_LOAD_CANCELLED");
  const { Page } = await import("./page");
  if (signal.aborted) throw Error("CAMPAIGNS_LOAD_CANCELLED");
  return {
    id: campaignsManifest.id,
    version: campaignsManifest.version,
    hostAbi: 1,
    runtime,
    workspace: Page,
  };
}
