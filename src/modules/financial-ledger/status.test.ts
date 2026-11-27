import { expect, it } from "vitest";
import { ledgerEntryRow, ledgerInvoiceRow } from "@/lib/financial-ledger";
it("does not replace pending status with an inferred overdue status", () => {
  const entry = { status: "OPEN", dueAt: "2000-01-01", issuedAt: "2000-01-01" };
  expect(ledgerEntryRow(entry as Parameters<typeof ledgerEntryRow>[0]).status).toBe("OPEN");
  expect(
    ledgerInvoiceRow({ ...entry, createdAt: entry.issuedAt } as unknown as Parameters<
      typeof ledgerInvoiceRow
    >[0]).status,
  ).toBe("OPEN");
});
it("preserves paid and released statuses regardless of due date", () => {
  for (const status of ["PAID", "RELEASED"]) {
    expect(
      ledgerEntryRow({ status, dueAt: "2000-01-01" } as Parameters<typeof ledgerEntryRow>[0])
        .status,
    ).toBe(status);
  }
});
