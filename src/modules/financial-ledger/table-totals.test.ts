import { expect, it } from "vitest";
import { financialTableTotals, signedFinancialValue } from "./table-totals";
it("sums entries and legacy invoices in cents, including interest/fines and settlement", () => {
  const rows = [
    {
      subtotalCents: 10000,
      discountCents: 500,
      totalCents: 9800,
      paidCents: 9800,
      entry: { interestCents: 100, fineCents: 200 },
    },
    {
      subtotalCents: 20000,
      discountCents: 1000,
      totalCents: 19400,
      paidCents: 0,
      invoice: { financialDetails: { interestCents: 150, fineCents: 250 } },
    },
  ];
  expect(
    financialTableTotals(rows as unknown as Parameters<typeof financialTableTotals>[0]),
  ).toEqual({ gross: 30000, discount: 1500, charges: 700, net: 29200, settled: 9800 });
  expect(
    financialTableTotals(rows.slice(0, 1) as unknown as Parameters<typeof financialTableTotals>[0])
      .gross,
  ).toBe(10000);
});
it("returns zero totals for no rows", () =>
  expect(financialTableTotals([])).toEqual({
    gross: 0,
    discount: 0,
    charges: 0,
    net: 0,
    settled: 0,
  }));

it("subtracts expenses from every monetary total", () => {
  const base = {
    subtotalCents: 10000,
    discountCents: 500,
    totalCents: 9800,
    paidCents: 9800,
    entry: { interestCents: 100, fineCents: 200 },
  };
  expect(
    financialTableTotals([
      { ...base, nature: "RECEIPT" },
      { ...base, nature: "EXPENSE" },
    ] as unknown as Parameters<typeof financialTableTotals>[0]),
  ).toEqual({ gross: 0, discount: 0, charges: 0, net: 0, settled: 0 });
  expect(
    financialTableTotals([{ ...base, nature: "EXPENSE" }] as unknown as Parameters<
      typeof financialTableTotals
    >[0]).net,
  ).toBe(-9800);
});

it("does not produce negative zero for expenses", () => {
  expect(
    Object.is(
      signedFinancialValue({ nature: "EXPENSE" } as Parameters<typeof signedFinancialValue>[0], 0),
      0,
    ),
  ).toBe(true);
  expect(
    Object.is(
      signedFinancialValue({ nature: "EXPENSE" } as Parameters<typeof signedFinancialValue>[0], -0),
      0,
    ),
  ).toBe(true);
});
