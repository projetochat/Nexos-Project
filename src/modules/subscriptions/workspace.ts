import type { PilotManifest, SharedPilotRuntime } from "@/lib/architecture-pilots/module-host";

/** Prepared module entry; current route registration remains authoritative until coordinated cutover. */
export const subscriptionsManifest: PilotManifest = {
  schemaVersion: 1,
  id: "subscriptions",
  version: "1.0.0",
  hostAbi: 1,
  routes: ["/assinaturas"],
};
export async function loadSubscriptionsWorkspace(runtime: SharedPilotRuntime, signal: AbortSignal) {
  if (signal.aborted) throw new Error("SUBSCRIPTIONS_LOAD_CANCELLED");
  const { SubscriptionsPage } = await import("./page");
  if (signal.aborted) throw new Error("SUBSCRIPTIONS_LOAD_CANCELLED");
  return {
    id: subscriptionsManifest.id,
    version: subscriptionsManifest.version,
    hostAbi: 1,
    runtime,
    workspace: SubscriptionsPage,
  };
}
