import * as React from "react";
import { useInfiniteQuery, type QueryKey } from "@tanstack/react-query";

/** Bounded server pages, accumulated only inside the selected, authorized query scope. */
export function useDashboardDrillPages<T extends { items: unknown[]; total: number; pageSize?: number; totalPages?: number; hasNext?: boolean }>(options: {
  queryKey: QueryKey; enabled: boolean; queryFn: (context: { page: number; signal: AbortSignal }) => Promise<T>;
}) {
  const query = useInfiniteQuery({
    queryKey: options.queryKey, enabled: options.enabled, initialPageParam: 1,
    queryFn: ({ pageParam, signal }) => options.queryFn({ page: pageParam, signal }),
    getNextPageParam: (last, pages) => {
      const count = pages.reduce((sum, page) => sum + page.items.length, 0);
      return last.items.length > 0 && count < last.total && last.hasNext !== false ? pages.length + 1 : undefined;
    },
  });
  const first = query.data?.pages[0];
  const data = first ? { ...first, items: query.data!.pages.flatMap(page => page.items) } as T : undefined;
  return { ...query, isError: query.isError && !first, data };
}

export function DashboardDrillScroll({ children, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage }: {
  children: React.ReactNode; hasNextPage?: boolean; isFetchingNextPage?: boolean; isFetchNextPageError?: boolean; fetchNextPage?: () => unknown;
}) {
  const root = React.useRef<HTMLDivElement>(null);
  const sentinel = React.useRef<HTMLDivElement>(null);
  const pending = React.useRef(false);
  const load = React.useCallback(() => {
    if (!hasNextPage || isFetchingNextPage || isFetchNextPageError || pending.current || !fetchNextPage) return;
    pending.current = true;
    void Promise.resolve(fetchNextPage()).finally(() => { pending.current = false; });
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);
  React.useEffect(() => {
    if (typeof IntersectionObserver === "undefined" || !sentinel.current) return;
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) load(); }, { root: root.current, rootMargin: "80px" });
    observer.observe(sentinel.current); return () => observer.disconnect();
  }, [load]);
  return <div ref={root} role="region" aria-label="Registros do detalhamento" tabIndex={0} style={{ maxHeight: "70dvh", overflowY: "auto" }} onScroll={event => {
    const element = event.currentTarget;
    if (element.scrollHeight - element.scrollTop - element.clientHeight < 80) load();
  }}>
    {children}<div ref={sentinel} aria-hidden="true" />
    {isFetchingNextPage && <p role="status" className="py-2 text-xs text-muted-foreground">Carregando mais registros…</p>}
    {isFetchNextPageError && <button type="button" className="py-2 text-sm text-primary" onClick={() => fetchNextPage?.()}>Tentar carregar novamente</button>}
  </div>;
}
