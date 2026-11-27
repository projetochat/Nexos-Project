import * as React from "react";

// Match semantic message boxes, never KPI cards, badges, field errors or buttons.
export const ADAPTIVE_ALERT_SELECTOR = [
  "[data-standard-alert]",
  "[data-confirmation-warning]",
  "[data-profile-info-alert]",
  'div.border:is([class*="bg-destructive/"],[class*="bg-warning/"],[class*="bg-info/"],[class*="bg-primary/"]):has(> svg:is(.lucide-triangle-alert,.lucide-alert-triangle,.lucide-info,.lucide-circle-alert))',
  'div.border:is([class*="bg-sky-50"],[class*="bg-blue-50"]):has(> svg.lucide-info)',
].join(",");

export function alertIconSizeForLines(lines: number) {
  return lines <= 1 ? 15 : lines === 2 ? 25 : 30;
}

/** Count actual rendered text rows, not characters, paragraph margins or the icon height. */
export function measureAlertTextLines(box: Element) {
  const doc = box.ownerDocument;
  const view = doc.defaultView;
  if (!view) return 0;
  const centers: Array<{ center: number; height: number }> = [];
  const walker = doc.createTreeWalker(box, 4 /* NodeFilter.SHOW_TEXT */);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    if (!node.textContent?.trim()) continue;
    const parent = node.parentElement;
    if (!parent || parent.closest('svg,button,input,select,textarea,[aria-hidden="true"],[hidden]'))
      continue;
    let visible = true;
    for (
      let ancestor: Element | null = parent;
      ancestor;
      ancestor = ancestor === box ? null : ancestor.parentElement
    ) {
      const style = view.getComputedStyle(ancestor);
      if (style.display === "none" || style.visibility === "hidden") {
        visible = false;
        break;
      }
    }
    if (!visible) continue;
    const range = doc.createRange();
    range.selectNodeContents(node);
    for (const rect of Array.from(range.getClientRects())) {
      if (rect.width <= 0 || rect.height <= 0) continue;
      const center = rect.top + rect.height / 2;
      // Inline emphasis can yield several rectangles on the same text baseline.
      if (
        !centers.some(
          (line) => Math.abs(line.center - center) < Math.min(line.height, rect.height) * 0.55,
        )
      ) {
        centers.push({ center, height: rect.height });
      }
    }
    range.detach();
  }
  return centers.length;
}

export function refreshAdaptiveAlertIcons(doc: Document) {
  const boxes = Array.from(doc.querySelectorAll<HTMLElement>(ADAPTIVE_ALERT_SELECTOR));
  for (const box of boxes) {
    const icon =
      Array.from(box.children).find((child) => child.tagName.toLowerCase() === "svg") ??
      box.querySelector(":scope > [data-alert-icon-frame] > svg");
    if (!icon) continue;
    const lines = measureAlertTextLines(box);
    // Hidden/unlaid-out boxes are measured again when visible or resized.
    if (!lines) continue;
    const value = `${alertIconSizeForLines(lines)}px`;
    if (box.style.getPropertyValue("--alert-icon-size") !== value)
      box.style.setProperty("--alert-icon-size", value);
    if (!icon.hasAttribute("data-adaptive-alert-icon"))
      icon.setAttribute("data-adaptive-alert-icon", "");
    // Existing manual boxes may carry Tailwind !w/!h utilities; inline important
    // makes the measured dimension authoritative without altering their colors.
    const sizedIcon = icon as SVGElement;
    for (const dimension of ["width", "height"]) {
      if (
        sizedIcon.style.getPropertyValue(dimension) !== value ||
        sizedIcon.style.getPropertyPriority(dimension) !== "important"
      ) {
        sizedIcon.style.setProperty(dimension, value, "important");
      }
    }
  }
  return boxes;
}

const activeDocuments = new WeakMap<Document, { users: number; stop: () => void }>();

export function observeAdaptiveAlertIcons(doc: Document) {
  const current = activeDocuments.get(doc);
  if (current) {
    current.users += 1;
    return () => release(doc);
  }
  const view = doc.defaultView;
  if (!view) return () => undefined;
  let frame: number | null = null;
  const observed = new Set<Element>();
  const update = () => {
    frame = null;
    const boxes = refreshAdaptiveAlertIcons(doc);
    const present = new Set<Element>(boxes);
    for (const old of observed)
      if (!present.has(old)) {
        resize?.unobserve(old);
        observed.delete(old);
      }
    for (const box of boxes)
      if (!observed.has(box)) {
        resize?.observe(box);
        observed.add(box);
      }
  };
  const schedule = () => {
    if (frame === null) frame = view.requestAnimationFrame(update);
  };
  const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
  const mutation = new MutationObserver(schedule);
  // Ignore our own style/data attribute writes so they cannot create an observer loop.
  mutation.observe(doc.body, { childList: true, subtree: true, characterData: true });
  view.addEventListener("resize", schedule);
  doc.fonts?.addEventListener("loadingdone", schedule);
  activeDocuments.set(doc, {
    users: 1,
    stop: () => {
      mutation.disconnect();
      resize?.disconnect();
      view.removeEventListener("resize", schedule);
      doc.fonts?.removeEventListener("loadingdone", schedule);
      if (frame !== null) view.cancelAnimationFrame(frame);
      observed.clear();
    },
  });
  schedule();
  return () => release(doc);
}

function release(doc: Document) {
  const current = activeDocuments.get(doc);
  if (current && --current.users === 0) {
    current.stop();
    activeDocuments.delete(doc);
  }
}

/** Includes message boxes rendered in modal portals, with a single observer per document. */
export function useAdaptiveAlertIcons() {
  React.useEffect(() => observeAdaptiveAlertIcons(document), []);
}
