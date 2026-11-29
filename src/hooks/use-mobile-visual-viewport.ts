import * as React from "react";

/** Fit the Chat shell to the visible viewport, including browser chrome/keyboard changes. */
export function useMobileVisualViewport(enabled: boolean) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const element = ref.current;
    if (!enabled || !element) return;
    const viewport = window.visualViewport;
    const mobile = window.matchMedia("(max-width: 767px)");
    const properties = ["height", "min-height", "position", "top", "left", "right"];
    const original = properties.map((key) => [key, element.style.getPropertyValue(key)] as const);
    const restore = () =>
      original.forEach(([key, value]) =>
        value ? element.style.setProperty(key, value) : element.style.removeProperty(key),
      );
    let frame: number | undefined;
    const update = () => {
      frame = undefined;
      // Let native pinch zoom retain its own panning and magnification behavior.
      if (!mobile.matches || (viewport && viewport.scale !== 1)) {
        restore();
        return;
      }
      const height = viewport?.height ?? window.innerHeight;
      if (height <= 0) return;
      element.style.height = `${height}px`;
      element.style.minHeight = `${height}px`;
      element.style.position = "fixed";
      // Safari pans the visual viewport when focusing an editor above its keyboard.
      // Follow that offset only during text entry; rubber-band scrolling keeps its normal origin.
      const focused = document.activeElement;
      const editing =
        focused instanceof HTMLElement &&
        element.contains(focused) &&
        (focused.matches("input,textarea") || focused.isContentEditable);
      element.style.top = `${editing ? Math.max(0, viewport?.offsetTop ?? 0) : 0}px`;
      element.style.left = "0";
      element.style.right = "0";
    };
    const schedule = () => {
      if (frame === undefined) frame = requestAnimationFrame(update);
    };
    update();
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    window.addEventListener("orientationchange", schedule);
    mobile.addEventListener("change", schedule);
    element.addEventListener("focusin", schedule);
    element.addEventListener("focusout", schedule);
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("orientationchange", schedule);
      mobile.removeEventListener("change", schedule);
      element.removeEventListener("focusin", schedule);
      element.removeEventListener("focusout", schedule);
      restore();
    };
  }, [enabled]);
  return ref;
}
