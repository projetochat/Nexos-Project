import { describe, it, expect, vi } from "vitest";
import { TelemetryCatalog } from "./telemetry-catalog";
const actor = { tenantId: "tenant-a", membershipId: "member-a", roleKey: "agent" } as never;
function fixture() {
  const read = vi
    .fn()
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ n: 0n }]);
  return {
    svc: new TelemetryCatalog({
      $transaction: <T>(fn: (transaction: { $queryRaw: typeof read }) => T) =>
        fn({ $queryRaw: read }),
    } as never),
    read,
  };
}
describe("event list filters", () => {
  it("binds all filters and tenant in both rows and count", async () => {
    const { svc, read } = fixture();
    await svc.list("rules", actor, {
      integrationId: "origin-a",
      category: "Energia",
      severity: "urgent",
    });
    expect(read).toHaveBeenCalledTimes(2);
    for (const [q] of read.mock.calls) {
      for (const value of ["tenant-a", "origin-a", "Energia", "urgent"])
        expect(q.values).toContain(value);
      for (const key of ["integrationId", "category", "severity"])
        expect(q.text).toContain(`data->>'${key}'=`);
    }
  });
  it.each([
    { integrationId: ["foreign"] },
    { category: "x".repeat(81) },
    { severity: "invalid" },
    { severity: ["normal"] },
  ])("rejects malformed filters before read", async (q) => {
    const { svc, read } = fixture();
    await expect(svc.list("rules", actor, q as never)).rejects.toMatchObject({ status: 400 });
    expect(read).not.toHaveBeenCalled();
  });
});
