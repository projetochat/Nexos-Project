import { describe, expect, it } from "vitest";
import { invoiceMatchesDatePeriod } from "./invoice-date-filter";

describe("financial date basis", () => {
  const invoice = { createdAt: "2026-11-16T11:27:45", dueAt: "2026-11-23T11:27:45" };
  it("shows today's issuance even when its maturity is next week", () => {
    expect(invoiceMatchesDatePeriod(invoice, "issued", "2026-11-16", "2026-11-16")).toBe(true);
    expect(invoiceMatchesDatePeriod(invoice, "due", "2026-11-16", "2026-11-16")).toBe(false);
    expect(invoiceMatchesDatePeriod(invoice, "due", "2026-11-23", "2026-11-23")).toBe(true);
  });
  it("includes both day boundaries and excludes the next day", () => {
    for (const createdAt of ["2026-11-16T00:00:00", "2026-11-16T23:59:59.999"]) {
      expect(
        invoiceMatchesDatePeriod({ ...invoice, createdAt }, "issued", "2026-11-16", "2026-11-16"),
      ).toBe(true);
    }
    expect(
      invoiceMatchesDatePeriod(
        { ...invoice, createdAt: "2026-11-17T00:00:00" },
        "issued",
        "2026-11-16",
        "2026-11-16",
      ),
    ).toBe(false);
  });
  it("does not substitute maturity for an invalid issuance date", () => {
    expect(
      invoiceMatchesDatePeriod(
        { ...invoice, createdAt: "invalid" },
        "issued",
        "2026-11-23",
        "2026-11-23",
      ),
    ).toBe(false);
    expect(invoiceMatchesDatePeriod(invoice, "issued", "", "")).toBe(true);
  });
});
