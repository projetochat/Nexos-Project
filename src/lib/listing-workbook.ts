import * as XLSX from "xlsx";
export type ExcelValue = string | number | boolean | Date | null | undefined;

export function listingWorkbook(
  headers: readonly string[],
  rows: readonly (readonly ExcelValue[])[],
) {
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    Array.from(headers),
    ...rows.map((row) => Array.from(row)),
  ]);
  sheet["!cols"] = headers.map((header, i) => ({
    wch: Math.min(
      50,
      Math.max(12, header.length + 2, ...rows.map((row) => String(row[i] ?? "").length + 2)),
    ),
  }));
  XLSX.utils.book_append_sheet(book, sheet, "Registros");
  return book;
}
