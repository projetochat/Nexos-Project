import { trackTabSessionStorage } from "./cross-tab-session-boundary";
import { invalidateExternalTrixusSession } from "./trixus-api";
import { hydrateSession, useSession } from "./session";
const watched = new Set([
  "trixus.api.accessToken",
  "trixus.api.refreshToken",
  "trixus.api.tenant",
  "trixus.session.logoutAt",
]);
/** Authenticated hydration follows invalidation; raw persisted user objects never grant access. */
export function startCrossTabSessionSync() {
  const tracking = trackTabSessionStorage();
  function sync(event: StorageEvent) {
    if (event.key !== null && !watched.has(event.key)) return;
    if (event.storageArea && event.storageArea !== window.localStorage) return;
    if (!tracking.changed()) return;
    tracking.adopt();
    invalidateExternalTrixusSession();
    const credentials =
      localStorage.getItem("trixus.api.accessToken") ||
      localStorage.getItem("trixus.api.refreshToken");
    useSession.setState({ user: null, impersonating: null, hydrated: !credentials, error: null });
    if (credentials) void hydrateSession();
  }
  window.addEventListener("storage", sync);
  return () => {
    window.removeEventListener("storage", sync);
    tracking.dispose();
  };
}
