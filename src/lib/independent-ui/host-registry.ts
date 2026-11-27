import { uiHostNamespaces } from "virtual:trixus-ui-host-namespaces";
import { expectedUiBundleId } from "../ui-bundle-identity";
import { currentIndependentUiSnapshot } from "./runtime";

declare global {
  var __TRIXUS_UI_HOST_NAMESPACES__:
    | { bundleId: string; namespaces: typeof uiHostNamespaces }
    | undefined;
}

// Runs in the real client graph before getRouter/hydration can import an external page.
export function installIndependentUiHost() {
  if (typeof window === "undefined" || !Object.keys(uiHostNamespaces).length) return;
  const bundleId = expectedUiBundleId();
  if (!bundleId) throw Error("UI_HOST_BUNDLE_ID_REQUIRED");
  const current = globalThis.__TRIXUS_UI_HOST_NAMESPACES__;
  if (current && (current.bundleId !== bundleId || current.namespaces !== uiHostNamespaces))
    throw Error("UI_HOST_SINGLETON_REINSTALL");
  globalThis.__TRIXUS_UI_HOST_NAMESPACES__ = { bundleId, namespaces: uiHostNamespaces };
  // Capture before React reconciles the document head and its inert JSON scripts.
  // Every later navigation in this document must retain the initial selection.
  currentIndependentUiSnapshot();
}
