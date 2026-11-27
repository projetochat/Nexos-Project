import { describe, expect, it, vi } from "vitest";
import { TelemetryService } from "./telemetry.service";
const actor = { tenantId: "tenant-a", membershipId: "member-a", roleKey: "agent" } as never;
function fixture() {
  const read = vi.fn().mockResolvedValue([]);
  return {
    read,
    service: new TelemetryService({
      $transaction: <T>(fn: (transaction: { $queryRaw: typeof read }) => T) =>
        fn({ $queryRaw: read }),
    } as never),
  };
}
describe("telemetry aggregate drill filters", () => {
  it("uses exact grouping labels including null coalescing and preserves tenant, period and existing filters", async () => {
    const { read, service } = fixture();
    await service.list(
      {
        from: "2026-11-01T00:00:00Z",
        to: "2026-11-02T00:00:00Z",
        integrationId: "selected-origin",
        drillGroup: "customers",
        drillSegment: "Empresa homônima",
      },
      actor,
    );
    expect(read).toHaveBeenCalledTimes(2);
    for (const [q] of read.mock.calls) {
      for (const value of ["tenant-a", "selected-origin", "customerName", "Empresa homônima"])
        expect(q.values).toContain(value);
      expect(q.text).toContain("coalesce(data->>");
      expect(q.text).toContain("'Não informado'");
      expect(q.text).not.toContain("Empresa homônima");
      expect(q.text).toContain("data->>'occurredAt'>=");
      expect(q.text).toContain("data->>'occurredAt'<");
    }
  });
  it.each([
    { drillGroup: "__proto__", drillSegment: "x" },
    { drillGroup: "customers" },
    { drillSegment: "x" },
    { drillGroup: "hours", drillSegment: "2026-11-01T00" },
  ])("rejects invalid or excluded segment %j before reading", async (filters) => {
    const { read, service } = fixture();
    await expect(service.list(filters, actor)).rejects.toMatchObject({ status: 400 });
    expect(read).not.toHaveBeenCalled();
  });
});
