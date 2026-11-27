import { describe, expect, it } from "vitest";
import {
  buildComposition,
  commercialFingerprint,
  date,
  money,
  normalizeProduct,
} from "./commercial-contracts";

describe("commercial input and frozen composition", () => {
  it.each([-1, 1.1, Infinity, 2147483648, "100"])("rejects unsafe monetary value %s", (value) =>
    expect(() => money(value)).toThrow(),
  );
  it.each(["2026-02-30", "2026-13-01", "not-a-date"])("rejects invalid calendar date %s", (value) =>
    expect(() => date(value)).toThrow(),
  );
  it("accepts leap dates and explicit timestamps", () => {
    expect(date("2028-02-29").toISOString()).toBe("2028-02-29T00:00:00.000Z");
    expect(date("2026-10-30T10:00:00-03:00").toISOString()).toBe("2026-10-30T13:00:00.000Z");
  });
  it("freezes names, quantities and prices without platform entitlements", () => {
    const product = {
      id: "p",
      name: "Support",
      status: "ACTIVE",
      items: [{ id: "i", name: "Seat", kind: "USERS" as const }],
    };
    const result = buildComposition(
      [{ productId: "p", items: [{ itemId: "i", quantity: 3, unitPriceCents: 1250 }] }],
      [product],
    );
    product.name = "Changed";
    product.items[0].name = "Changed";
    expect(result.referenceCents).toBe(3750);
    expect(result.snapshot[0].productName).toBe("Support");
    expect(result.snapshot[0].items[0].name).toBe("Seat");
    expect(JSON.stringify(result)).not.toContain("moduleKey");
  });
  it.each([[null], [{ productId: "p", items: [null] }]])(
    "rejects malformed nested composition",
    (input) => {
      expect(() =>
        buildComposition(input as never, [
          { id: "p", name: "P", status: "ACTIVE", items: [{ id: "i", name: "I", kind: "USERS" }] },
        ]),
      ).toThrow("inválid");
    },
  );
  it("rejects duplicated normalized names and immutable item kind changes", () => {
    const base = { code: "P", name: "P", description: "P" };
    expect(() =>
      normalizeProduct({
        ...base,
        items: [
          { name: "Seat", kind: "USERS" },
          { name: "SEAT", kind: "USERS" },
        ],
      }),
    ).toThrow();
    expect(() =>
      normalizeProduct({ ...base, items: [{ id: "i", name: "Seat", kind: "CONNECTIONS" }] }, [
        { id: "i", name: "Seat", kind: "USERS" },
      ]),
    ).toThrow();
  });
  it("canonicalizes object ordering for idempotency but preserves values", () => {
    expect(commercialFingerprint({ b: 2, a: 1 })).toBe(commercialFingerprint({ a: 1, b: 2 }));
    expect(commercialFingerprint({ a: 2 })).not.toBe(commercialFingerprint({ a: 1 }));
  });
});
