import { describe, it, expect, vi } from "vitest";
import { TelemetryCatalog } from "./telemetry-catalog";
const actor = { tenantId: "tenant-a", membershipId: "member-a", roleKey: "agent" } as never;
function fixture() {
  const read = vi
    .fn()
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ n: 0n }]);
  const tx = { $queryRaw: read };
  const db = { $transaction: vi.fn(<T>(fn: (transaction: typeof tx) => T) => fn(tx)) };
  return { svc: new TelemetryCatalog(db as never), read, db };
}
describe("vehicle resource filters", () => {
  it("uses the same bound tenant/category/customer predicates for rows and count", async () => {
    const { svc, read } = fixture();
    const customer = "customer-a' OR 1=1 --";
    const result = await svc.list("vehicles", actor, {
      category: "moto",
      customerId: customer,
      page: "2",
      pageSize: "10",
    });
    expect(result).toMatchObject({ total: 0, page: 2, pageSize: 10 });
    expect(read).toHaveBeenCalledTimes(2);
    for (const [q] of read.mock.calls) {
      expect(q.values).toContain("tenant-a");
      expect(q.values).toContain("moto");
      expect(q.values).toContain(customer);
      expect(q.text).not.toContain(customer);
      expect(q.text).toContain("data->>'deletedAt' IS NULL");
      expect(q.text).toContain("data->>'category'=");
      expect(q.text).toContain("data->>'customerId'=");
    }
  });
  it.each([
    { category: "invalid" },
    { category: ["moto"] },
    { customerId: ["foreign"] },
    { customerId: "x".repeat(192) },
  ])("rejects invalid values before reading", async (q) => {
    const { svc, read } = fixture();
    await expect(svc.list("vehicles", actor, q as never)).rejects.toMatchObject({ status: 400 });
    expect(read).not.toHaveBeenCalled();
  });
  it("rejects portal context before reading", async () => {
    const { svc, read } = fixture();
    await expect(
      svc.list("vehicles", { ...actor, portalAccessId: "portal" }),
    ).rejects.toMatchObject({ status: 403 });
    expect(read).not.toHaveBeenCalled();
  });
});

describe("resource header ordering", () => {
  it("orders before LIMIT/OFFSET and binds the allowed JSON key", async () => {
    const { svc, read } = fixture();
    await svc.list("vehicles", actor, {
      sortBy: "driver",
      sortDirection: "desc",
      page: "2",
      pageSize: "10",
    });
    const q = read.mock.calls[0][0];
    expect(q.values).toContain("driver");
    expect(q.values).toContain("tenant-a");
    expect(q.text).toMatch(/ORDER BY[\s\S]*DESC[\s\S]*LIMIT[\s\S]*OFFSET/);
  });
  it.each([
    { sortBy: "name; DROP TABLE customers" },
    { sortDirection: "sideways" },
    { sortBy: ["name"] },
  ])("rejects unsupported sort before reading", async (sort) => {
    const { svc, read } = fixture();
    await expect(svc.list("vehicles", actor, sort as never)).rejects.toMatchObject({ status: 400 });
    expect(read).not.toHaveBeenCalled();
  });
});
