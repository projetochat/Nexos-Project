import * as React from "react";
import { ArrowDown, ArrowUp } from "lucide-react";

export type ColumnSortState = { field: string; direction: "asc" | "desc" } | null;
export function columnSortAria(current: ColumnSortState, field?: string): "ascending" | "descending" | "none" {
  if (!field || !current || current.field !== field) return "none";
  return current.direction === "asc" ? "ascending" : "descending";
}
export function nextColumnSort(current: ColumnSortState, field: string): ColumnSortState {
  if (current?.field !== field) return { field, direction: "asc" };
  return current.direction === "asc" ? { field, direction: "desc" } : null;
}
/** Apply to the full loaded dataset before pagination; server-paged tables must sort through their API. */
export function sortTableRecords<T>(records: readonly T[], sort: ColumnSortState, value: (record: T, field: string) => string | number | null | undefined): T[] {
  if (!sort) return [...records];
  return records.map((record, index) => ({record,index})).sort((a,b) => {
    const av=value(a.record,sort.field), bv=value(b.record,sort.field);
    const result=typeof av === "number" && typeof bv === "number" ? av-bv : String(av ?? "").localeCompare(String(bv ?? ""), "pt-BR", {numeric:true,sensitivity:"base"});
    return (sort.direction === "desc" ? -result : result) || a.index-b.index;
  }).map(({record}) => record);
}
export function ColumnSortButton({label,direction,onClick}: {label:string;direction?:"asc"|"desc";onClick:()=>void}) {
  return <button type="button" data-column-header-sort onClick={onClick} aria-label={`Ordenar por ${label}`} className="w-full bg-transparent text-inherit" style={{textAlign:"inherit",font:"inherit",letterSpacing:"inherit",textTransform:"inherit"}}><span className="relative inline-block">{label}<span aria-hidden="true" className={`absolute left-full top-1/2 ml-0.5 inline-flex h-3 w-3 -translate-y-1/2 ${direction ? "" : "invisible"}`}>{direction === "desc" ? <ArrowDown className="h-3 w-3"/> : <ArrowUp className="h-3 w-3"/>}</span></span></button>;
}
