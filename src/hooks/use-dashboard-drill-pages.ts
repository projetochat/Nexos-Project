import { useInfiniteQuery, type QueryKey } from "@tanstack/react-query";
/** Bounded server pages, accumulated only inside the selected, authorized query scope. */
export function useDashboardDrillPages<
  T extends {
    items: unknown[];
    total: number;
    pageSize?: number;
    totalPages?: number;
    hasNext?: boolean;
  },
>(options: {
  queryKey: QueryKey;
  enabled: boolean;
  queryFn: (context: { page: number; signal: AbortSignal }) => Promise<T>;
}) {
  const query = useInfiniteQuery({
    queryKey: options.queryKey,
    enabled: options.enabled,
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) => options.queryFn({ page: pageParam, signal }),
    getNextPageParam: (last, pages) => {
      const count = pages.reduce((sum, page) => sum + page.items.length, 0);
      return last.items.length > 0 && count < last.total && last.hasNext !== false
        ? pages.length + 1
        : undefined;
    },
  });
  const first = query.data?.pages[0];
  const data = first
    ? ({ ...first, items: query.data!.pages.flatMap((page) => page.items) } as T)
    : undefined;
  return { ...query, isError: query.isError && !first, data };
}
