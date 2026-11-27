import * as React from "react";
import { ArrowDown } from "lucide-react";

export function ScrollToLatestButton({
  scrollRef,
}: {
  scrollRef: React.RefObject<HTMLDivElement | null>;
}) {
  const [visible, setVisible] = React.useState(false);

  React.useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const update = () =>
      setVisible(element.scrollHeight - element.scrollTop - element.clientHeight > 160);
    update();
    element.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    observer?.observe(element);
    if (element.firstElementChild) observer?.observe(element.firstElementChild);
    return () => {
      element.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      observer?.disconnect();
    };
  }, [scrollRef]);

  if (!visible) return null;
  return (
    <button
      type="button"
      aria-label="Ir para a última mensagem"
      title="Ir para a última mensagem"
      className="absolute bottom-full right-4 z-20 mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-border bg-surface text-foreground shadow-md transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      onClick={() => {
        const element = scrollRef.current;
        if (!element) return;
        const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        element.scrollTo({
          top: element.scrollHeight,
          behavior: reducedMotion ? "auto" : "smooth",
        });
      }}
    >
      <ArrowDown className="h-5 w-5" aria-hidden="true" />
    </button>
  );
}
