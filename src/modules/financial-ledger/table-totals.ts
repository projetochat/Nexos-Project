import type { LedgerRow } from "@/lib/financial-ledger";
export function interestAndFine(row: LedgerRow) {
  return (
    (row.entry?.interestCents ?? Number(row.invoice?.financialDetails?.interestCents ?? 0)) +
    (row.entry?.fineCents ?? Number(row.invoice?.financialDetails?.fineCents ?? 0))
  );
}
export function signedFinancialValue(row: LedgerRow, cents: number) {
  if (cents === 0) return 0;
  return row.nature === "EXPENSE" ? -Math.abs(cents) : cents;
}
/** Sum the filtered rows in cents, before pagination; the workspace scopes one currency. */
export function financialTableTotals(rows: LedgerRow[]) {
  return rows.reduce(
    (sum, row) => ({
      gross: sum.gross + signedFinancialValue(row, row.subtotalCents),
      discount: sum.discount + signedFinancialValue(row, row.discountCents),
      charges: sum.charges + signedFinancialValue(row, interestAndFine(row)),
      net: sum.net + signedFinancialValue(row, row.totalCents),
      settled: sum.settled + signedFinancialValue(row, row.paidCents ?? 0),
    }),
    { gross: 0, discount: 0, charges: 0, net: 0, settled: 0 },
  );
}
