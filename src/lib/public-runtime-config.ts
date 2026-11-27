import {
  validatePublicRuntime,
  type PublicRuntimeConfig,
  type PublicRuntimeKey,
} from "../../scripts/architecture/public-runtime-contract.mjs";
import { expectedUiBundleId } from "./ui-bundle-identity";

declare global {
  var __TRIXUS_PUBLIC_RUNTIME__: PublicRuntimeConfig | undefined;
}
/** A page/process pins one public configuration. No tokens, cookies or private environment are read. */
export function publicRuntimeConfig() {
  if (typeof document !== "undefined" && !globalThis.__TRIXUS_PUBLIC_RUNTIME__) {
    const element = document.getElementById("trixus-public-runtime");
    if (element) {
      const config = validatePublicRuntime(JSON.parse(element.textContent ?? ""));
      if (!expectedUiBundleId() || config.bundleId !== expectedUiBundleId())
        throw Error("PUBLIC_CONFIG_BUNDLE_MISMATCH");
      globalThis.__TRIXUS_PUBLIC_RUNTIME__ = config;
    }
  }
  return globalThis.__TRIXUS_PUBLIC_RUNTIME__;
}
export function publicSetting(key: PublicRuntimeKey, legacyValue: string | undefined) {
  return publicRuntimeConfig()?.values[key] ?? legacyValue;
}
export function publicAssetUrl(path: string) {
  if (!/^\/(?:brands\/)?[a-z0-9-]+\.(?:png|svg|ico)(?:\?[a-zA-Z0-9_=-]+)?$/.test(path))
    throw Error("INVALID_PUBLIC_ASSET_PATH");
  const config = publicRuntimeConfig();
  return config ? `/host/${config.bundleId}/public${path}` : path;
}
