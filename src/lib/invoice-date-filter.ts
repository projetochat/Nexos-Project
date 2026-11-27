export type InvoiceDateBasis = "issued" | "due";

/** The financial period defaults to issuance; maturity remains an explicit choice. */
export function invoiceMatchesDatePeriod(
  invoice: { createdAt: string; dueAt: string },
  basis: InvoiceDateBasis,
  start: string,
  end: string,
): boolean {
  if (!start && !end) return true;
  const timestamp = new Date(basis === "due" ? invoice.dueAt : invoice.createdAt).getTime();
  return (
    Number.isFinite(timestamp) &&
    (!start || timestamp >= new Date(`${start}T00:00:00`).getTime()) &&
    (!end || timestamp <= new Date(`${end}T23:59:59.999`).getTime())
  );
}
