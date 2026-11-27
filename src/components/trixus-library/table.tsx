import * as React from "react";

/** Shared semantic table primitives. Content, column widths and business interactions remain with the screen. */
export const DataTable = React.forwardRef<
  HTMLTableElement,
  React.TableHTMLAttributes<HTMLTableElement>
>((props, ref) => <table data-library-table ref={ref} {...props} />);
DataTable.displayName = "DataTable";
export const DataTableHead = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>((props, ref) => <thead ref={ref} {...props} />);
DataTableHead.displayName = "DataTableHead";
export const DataTableBody = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tbody
    ref={ref}
    className={`[&>tr+tr>td]:border-t [&>tr+tr>td]:border-border ${className ?? ""}`}
    {...props}
  />
));
DataTableBody.displayName = "DataTableBody";
export const DataTableFoot = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>((props, ref) => <tfoot ref={ref} {...props} />);
DataTableFoot.displayName = "DataTableFoot";
export const DataTableRow = React.forwardRef<
  HTMLTableRowElement,
  React.HTMLAttributes<HTMLTableRowElement>
>((props, ref) => <tr ref={ref} {...props} />);
DataTableRow.displayName = "DataTableRow";
export const DataTableHeaderCell = React.forwardRef<
  HTMLTableCellElement,
  React.ThHTMLAttributes<HTMLTableCellElement>
>((props, ref) => <th ref={ref} {...props} />);
DataTableHeaderCell.displayName = "DataTableHeaderCell";
export const DataTableCell = React.forwardRef<
  HTMLTableCellElement,
  React.TdHTMLAttributes<HTMLTableCellElement>
>((props, ref) => <td ref={ref} {...props} />);
DataTableCell.displayName = "DataTableCell";
