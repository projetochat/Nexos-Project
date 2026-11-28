import * as React from "react";
import { hasManagedSelectorLayer } from "./use-selector-dismiss";

let users = 0;
let consumeClick = false;
const selectorQuery =
  '[data-selector-popup], [role="listbox"], [role="menu"], [data-radix-popper-content-wrapper]';
function begin(event: Event) {
  if (hasManagedSelectorLayer()) {
    consumeClick = false;
    return;
  }
  if (!document.querySelector('[role="dialog"], [role="alertdialog"]')) {
    consumeClick = false;
    return;
  }
  const target = event.target;
  if (!(target instanceof Node)) return;
  const panels = Array.from(document.querySelectorAll<HTMLElement>(selectorQuery)).filter(
    (panel) =>
      panel.getAttribute("data-state") !== "closed" &&
      !panel.hidden &&
      getComputedStyle(panel).display !== "none",
  );
  consumeClick = panels.length > 0 && !panels.some((panel) => panel.contains(target));
}
function click(event: Event) {
  if (!consumeClick) return;
  consumeClick = false;
  event.preventDefault();
  event.stopImmediatePropagation();
}
function cancel() {
  consumeClick = false;
}
/** Coordinates portalled/native-library selectors with the containing modal.
 * Their own outside handler closes the popup; only the matching click is consumed. */
export function useModalSelectorBoundary(open: boolean) {
  React.useEffect(() => {
    if (!open) return;
    if (users++ === 0) {
      document.addEventListener("pointerdown", begin, true);
      document.addEventListener("click", click, true);
      document.addEventListener("pointercancel", cancel, true);
    }
    return () => {
      if (--users === 0) {
        document.removeEventListener("pointerdown", begin, true);
        document.removeEventListener("click", click, true);
        document.removeEventListener("pointercancel", cancel, true);
        consumeClick = false;
      }
    };
  }, [open]);
}
