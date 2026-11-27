import { describe, it, expect, vi } from "vitest";
import { TelemetryService } from "./telemetry.service";
const actor = { tenantId: "tenant-a", membershipId: "member-a", roleKey: "agent" } as never;
function fixture() {
  const read = vi.fn().mockResolvedValue([]);
  return {
    read,
    svc: new TelemetryService({
      $transaction: <T>(fn: (transaction: { $queryRaw: typeof read }) => T) =>
        fn({ $queryRaw: read }),
    } as never),
  };
}
describe("occurrence header ordering", () => {
  it("binds allowed sort key and tenant while keeping ordering before page offset", async () => {
    const { svc, read } = fixture();
    await svc.list(
      { sortBy: "customerName", sortDirection: "asc", page: "2", pageSize: "25" },
      actor,
    );
    const q = read.mock.calls[0][0];
    expect(q.values).toContain("customerName");
    expect(q.values).toContain("tenant-a");
    expect(q.text).toMatch(/ORDER BY[\s\S]*ASC[\s\S]*LIMIT[\s\S]*OFFSET/);
  });
  it.each([{ sortBy: "tenant_id;drop" }, { sortDirection: "sideways" }])(
    "rejects invalid sorts without queries",
    async (sort) => {
      const { svc, read } = fixture();
      await expect(svc.list(sort, actor)).rejects.toMatchObject({ status: 400 });
      expect(read).not.toHaveBeenCalled();
    },
  );
});
