// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
const download = vi.hoisted(() => vi.fn());
vi.mock("xlsx", async (original) => ({
  ...(await original<typeof import("xlsx")>()),
  writeFile: download,
}));
import * as XLSX from "xlsx";
import { ExportExcelButton } from "./export-excel-button";
import { listingWorkbook } from "@/lib/listing-workbook";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => {
  if (root) React.act(() => root!.unmount());
  root = undefined;
  document.body.innerHTML = "";
  download.mockReset();
});
it("creates a real XLSX roundtrip containing only explicit columns and treats formulas as text", () => {
  const book = listingWorkbook(
    ["Nome", "Valor"],
    [
      ["=SUM(A1:A2)", 12.5],
      ["Contato", null],
    ],
  );
  const bytes = XLSX.write(book, { type: "array", bookType: "xlsx" });
  const read = XLSX.read(bytes, { type: "array" });
  expect(read.SheetNames).toEqual(["Registros"]);
  const sheet = read.Sheets.Registros;
  expect(sheet.A2.t).toBe("s");
  expect(sheet.A2.f).toBeUndefined();
  expect(sheet.B2.v).toBe(12.5);
  expect(XLSX.utils.sheet_to_json(sheet, { header: 1 })).toEqual([
    ["Nome", "Valor"],
    ["=SUM(A1:A2)", 12.5],
    ["Contato"],
  ]);
});
it("uses only an icon, exact hover, accessible name, and downloads the supplied page", () => {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  React.act(() =>
    root!.render(
      <ExportExcelButton fileName="clientes" headers={["Cliente"]} rows={[["Aurora"]]} />,
    ),
  );
  const button = host.querySelector("button")!;
  expect(button.textContent).toBe("");
  expect(button.title).toBe("Exportar Excel");
  expect(button.getAttribute("aria-label")).toBe("Exportar Excel");
  React.act(() => button.click());
  expect(download).toHaveBeenCalledTimes(1);
  expect(download.mock.calls[0][1]).toMatch(/^clientes-\d{4}-\d{2}-\d{2}\.xlsx$/);
  expect(
    XLSX.utils.sheet_to_json(download.mock.calls[0][0].Sheets.Registros, { header: 1 }),
  ).toEqual([["Cliente"], ["Aurora"]]);
});
it("hides the export action when there are no records", () => {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  React.act(() =>
    root!.render(<ExportExcelButton fileName="clientes" headers={["Cliente"]} rows={[]} />),
  );
  expect(host.querySelector("button")).toBeNull();
  expect(download).not.toHaveBeenCalled();
});
it("keeps export disabled when records exist but access is unavailable", () => {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  React.act(() =>
    root!.render(
      <ExportExcelButton fileName="clientes" headers={["Cliente"]} rows={[["Aurora"]]} disabled />,
    ),
  );
  const button = host.querySelector("button")!;
  expect(button.disabled).toBe(true);
  React.act(() => button.click());
  expect(download).not.toHaveBeenCalled();
});
