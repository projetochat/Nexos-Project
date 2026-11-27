import * as React from "react";
import { DataTable } from "./table";
import "./compact-financial-table.css";

/** Opt-in financial ledger density; never changes the default registration table. */
export const CompactFinancialTable = React.forwardRef<
  HTMLTableElement,
  React.TableHTMLAttributes<HTMLTableElement>
>((props, ref) => <DataTable {...props} ref={ref} data-financial-compact-table />);
CompactFinancialTable.displayName = "CompactFinancialTable";
