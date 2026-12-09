export type IntegrationPage<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};

export async function loadAllIntegrationPages<T extends { id: string }>(
  fetchPage: (page: number, pageSize: number, signal: AbortSignal) => Promise<IntegrationPage<T>>,
  signal: AbortSignal,
) {
  const pageSize = 50;
  const first = await fetchPage(1, pageSize, signal);
  const items = [...first.items];
  for (let page = 2; page <= Math.ceil(first.total / pageSize); page++) {
    signal.throwIfAborted();
    const result = await fetchPage(page, pageSize, signal);
    items.push(...result.items);
  }
  return { ...first, items: [...new Map(items.map((item) => [item.id, item])).values()] };
}
