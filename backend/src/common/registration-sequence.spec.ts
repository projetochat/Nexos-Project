import { describe, expect, it, vi } from "vitest";
import {
  nextCustomerRegistrationNumber,
  nextProductRegistrationNumber,
} from "./registration-sequence";

describe("registration sequence allocation", () => {
  it("uses a tenant-scoped atomic counter and returns the database number", async () => {
    const query = vi.fn().mockResolvedValue([{ currentNumber: 7 }]);
    expect(await nextCustomerRegistrationNumber({ $queryRaw: query } as never, "tenant-a")).toBe(7);
    const sql = query.mock.calls[0][0];
    expect(sql.values).toEqual(["customers:tenant-a"]);
    expect(sql.sql).toContain('ON CONFLICT ("scope") DO UPDATE');
    expect(sql.sql).toContain('RETURNING "currentNumber"');
    expect(sql.sql).toContain('"customer_registration_sequences"');
  });
  it("keeps the product catalog global rather than sharing a customer counter", async () => {
    const query = vi.fn().mockResolvedValue([{ currentNumber: 2 }]);
    expect(await nextProductRegistrationNumber({ $queryRaw: query } as never)).toBe(2);
    expect(query.mock.calls[0][0].values).toEqual(["products:global"]);
    expect(query.mock.calls[0][0].sql).toContain('"product_registration_sequences"');
  });
  it("rejects exhaustion instead of reusing a number", async () => {
    const query = vi.fn().mockResolvedValue([]);
    await expect(nextProductRegistrationNumber({ $queryRaw: query } as never)).rejects.toThrow(
      "reservar",
    );
    expect(query.mock.calls[0][0].sql).toContain('"currentNumber" < 2147483647');
  });
  it("does not allocate without a tenant", async () => {
    const query = vi.fn();
    expect(() => nextCustomerRegistrationNumber({ $queryRaw: query } as never, "")).toThrow(
      "Empresa",
    );
    expect(query).not.toHaveBeenCalled();
  });
});
