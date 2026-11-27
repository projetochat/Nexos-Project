import * as React from "react";
import * as XLSX from "xlsx";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui-kit";

export type ExcelValue = string | number | boolean | Date | null | undefined;
export function listingWorkbook(headers: readonly string[], rows: readonly (readonly ExcelValue[])[]) {
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([Array.from(headers), ...rows.map(row => Array.from(row))]);
  sheet["!cols"] = headers.map((header, i) => ({ wch: Math.min(50, Math.max(12, header.length + 2, ...rows.map(row => String(row[i] ?? "").length + 2))) }));
  XLSX.utils.book_append_sheet(book, sheet, "Registros");
  return book;
}

/** Exports only the already-authorized, displayed page. Never fetches more records. */
export function ExportExcelButton({ headers, rows, fileName, disabled = false }: {
  headers: readonly string[];
  rows: readonly (readonly ExcelValue[])[];
  fileName: string;
  disabled?: boolean;
}) {
  if (rows.length === 0) return null;
  const blocked = disabled;
  return <Button type="button" size="icon" variant="secondary" aria-label="Exportar Excel" title="Exportar Excel" disabled={blocked} onClick={() => {
    if (blocked) return;
    try {
      const prefix = fileName.replace(/[^a-zA-Z0-9_-]/g, "-");
      XLSX.writeFile(listingWorkbook(headers, rows), `${prefix}-${new Date().toISOString().slice(0, 10)}.xlsx`);
      toast.success("Exportação gerada", { description: `${rows.length} registro(s) exportado(s).` });
    } catch {
      toast.error("Não foi possível gerar o Excel. Tente novamente.");
    }
  }}><Download className="h-4 w-4" aria-hidden="true" /></Button>;
}
