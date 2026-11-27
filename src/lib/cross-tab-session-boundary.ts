/** Credentials stay in their existing storage; only this tab's opaque comparison is kept in memory. */
const keys = ["trixus.api.refreshToken", "trixus.api.tenant"];
let boundary: { stamp: string } | null = null;
function stamp() {
  return JSON.stringify(keys.map((key) => localStorage.getItem(key)));
}
export function adoptLocalSessionStorage() {
  if (boundary) boundary.stamp = stamp();
}
export function assertTabSessionStorage() {
  if (boundary && boundary.stamp !== stamp()) throw new DOMException(undefined, "AbortError");
}
export function trackTabSessionStorage() {
  const active = { stamp: stamp() };
  boundary = active;
  return {
    changed: () => active.stamp !== stamp(),
    adopt: () => {
      active.stamp = stamp();
    },
    dispose: () => {
      if (boundary === active) boundary = null;
    },
  };
}
