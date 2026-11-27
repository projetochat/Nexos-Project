import * as React from "react";

const changedEvent = "trixus-sidebar-hover-preference";
/** User-specific browser preference; preserves the existing hover behavior by default. */
export function useSidebarHoverPreference(userId?: string) {
  const key = `trixus:sidebar-hover:${userId ?? "anonymous"}`;
  const read = React.useCallback(() => {
    try {
      return localStorage.getItem(key) !== "false";
    } catch {
      return true;
    }
  }, [key]);
  const [enabled, setEnabled] = React.useState(read);
  React.useEffect(() => {
    const refresh = () => setEnabled(read());
    refresh();
    window.addEventListener(changedEvent, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(changedEvent, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [read]);
  const update = (value: boolean) => {
    try {
      localStorage.setItem(key, String(value));
    } catch {
      /* Keep usable in memory. */
    }
    setEnabled(value);
    window.dispatchEvent(new Event(changedEvent));
  };
  return [enabled, update] as const;
}
