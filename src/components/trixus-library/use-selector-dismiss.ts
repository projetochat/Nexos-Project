import * as React from "react";

type Layer = { contains: (target: Node) => boolean; close: () => void };
const layers: Layer[] = [];
export function hasManagedSelectorLayer() {
  return layers.length > 0;
}
/** One outside gesture dismisses only the top selector, never its parent modal. */
export function useSelectorDismiss(
  open: boolean,
  refs: readonly React.RefObject<HTMLElement | null>[],
  close: () => void,
) {
  const latest = React.useRef({ refs, close });
  latest.current = { refs, close };
  React.useEffect(() => {
    if (!open) return;
    const layer: Layer = {
      contains: (target) => latest.current.refs.some((ref) => ref.current?.contains(target)),
      close: () => latest.current.close(),
    };
    layers.push(layer);
    const outside = (event: Event) => {
      if (
        layers.at(-1) !== layer ||
        !(event.target instanceof Node) ||
        layer.contains(event.target)
      )
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
      // Keep the layer until click so the same physical gesture cannot hit a backdrop.
      if (event.type === "click") layer.close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || layers.at(-1) !== layer) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      layer.close();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("mousedown", outside, true);
    document.addEventListener("click", outside, true);
    document.addEventListener("keydown", escape, true);
    return () => {
      layers.splice(layers.indexOf(layer), 1);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("mousedown", outside, true);
      document.removeEventListener("click", outside, true);
      document.removeEventListener("keydown", escape, true);
    };
  }, [open]);
}
