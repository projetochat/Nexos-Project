declare const __TRIXUS_UI_BUNDLE_ID__: string | undefined;
/** Replaced in prepared release builds; legacy/dev builds have no runtime-config activation. */
export function expectedUiBundleId() {
  return typeof __TRIXUS_UI_BUNDLE_ID__ === "undefined" ? undefined : __TRIXUS_UI_BUNDLE_ID__;
}
