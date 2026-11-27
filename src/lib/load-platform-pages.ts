import type { PaginatedResponse } from "./trixus-api";

/** Collect atomically: an interrupted or repeated page never becomes a partial success. */
export async function loadPlatformPages<T extends { id: string }>(
  request: (params: { page: number; pageSize: number }) => Promise<PaginatedResponse<T>>,
  pageSize = 100,
): Promise<T[]> {
  const items = new Map<string, T>();
  let totalPages = 1;
  let expectedTotal: number | undefined;
  for (let page = 1; page <= totalPages; page += 1) {
    const response = await request({ page, pageSize });
    if (
      response.page !== page ||
      !Number.isSafeInteger(response.totalPages) ||
      response.totalPages < 1 ||
      !Number.isSafeInteger(response.total) ||
      response.total < 0 ||
      !Array.isArray(response.items)
    )
      throw new Error("A consulta retornou uma página inválida. Atualize para tentar novamente.");
    if (page === 1) {
      totalPages = response.totalPages;
      expectedTotal = response.total;
    }
    if (response.totalPages !== totalPages || response.total !== expectedTotal)
      throw new Error("Os registros mudaram durante a consulta. Atualize para tentar novamente.");
    let added = 0;
    for (const item of response.items) {
      if (!item?.id) throw new Error("A consulta retornou um registro inválido.");
      if (!items.has(item.id)) {
        items.set(item.id, item);
        added += 1;
      }
    }
    if ((page < totalPages && !response.items.length) || (page > 1 && !added))
      throw new Error("A consulta repetiu ou omitiu uma página. Atualize para tentar novamente.");
  }
  if (items.size !== expectedTotal)
    throw new Error("A consulta ficou incompleta. Atualize para tentar novamente.");
  return [...items.values()];
}
