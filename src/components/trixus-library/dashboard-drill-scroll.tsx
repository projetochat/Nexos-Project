import { useDashboardDrillPages } from "@/hooks/use-dashboard-drill-pages";
import * as React from "react";
import { useInfiniteQuery, type QueryKey } from "@tanstack/react-query";

export function DashboardDrillScroll({
  children,
  hasNextPage,
  isFetchingNextPage,
  isFetchNextPageError,
  fetchNextPage,
}: {
  children: React.ReactNode;
  hasNextPage?: boolean;
  isFetchingNextPage?: boolean;
  isFetchNextPageError?: boolean;
  fetchNextPage?: () => unknown;
}) {
  const root = React.useRef<HTMLDivElement>(null);
  const sentinel = React.useRef<HTMLDivElement>(null);
  const pending = React.useRef(false);
  const load = React.useCallback(() => {
    if (
      !hasNextPage ||
      isFetchingNextPage ||
      isFetchNextPageError ||
      pending.current ||
      !fetchNextPage
    )
      return;
    pending.current = true;
    void Promise.resolve(fetchNextPage()).finally(() => {
      pending.current = false;
    });
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);
  React.useEffect(() => {
    if (typeof IntersectionObserver === "undefined" || !sentinel.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) load();
      },
      { root: root.current, rootMargin: "80px" },
    );
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [load]);
  return (
    <div
      ref={root}
      role="region"
      aria-label="Registros do detalhamento"
      tabIndex={0}
      style={{ maxHeight: "70dvh", overflowY: "auto" }}
      onScroll={(event) => {
        const element = event.currentTarget;
        if (element.scrollHeight - element.scrollTop - element.clientHeight < 80) load();
      }}
    >
      {children}
      <div ref={sentinel} aria-hidden="true" />
      {isFetchingNextPage && (
        <p role="status" className="py-2 text-xs text-muted-foreground">
          Carregando mais registros…
        </p>
      )}
      {isFetchNextPageError && (
        <button
          type="button"
          className="py-2 text-sm text-primary"
          onClick={() => fetchNextPage?.()}
        >
          Tentar carregar novamente
        </button>
      )}
    </div>
  );
}
