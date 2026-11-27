import { expect, it, vi } from "vitest";
import { recordMembershipAccess } from "./membership-last-access";
it("records access only for the exact active tenant membership and preserves edit timestamps", async () => {
  const execute = vi.fn().mockResolvedValue(1);
  await recordMembershipAccess({ $executeRaw: execute } as never, {
    id: "member-a",
    tenantId: "tenant-a",
    userId: "user-a",
  });
  const sql = execute.mock.calls[0][0];
  expect(sql.values).toEqual(["member-a", "tenant-a", "user-a"]);
  expect(sql.sql).toContain("GREATEST");
  expect(sql.sql).toContain("CURRENT_TIMESTAMP");
  expect(sql.sql).toContain("status = 'ACTIVE'");
  expect(sql.sql).not.toContain("updatedAt");
});
it("does not conceal a persistence failure from the owning login transaction", async () => {
  await expect(
    recordMembershipAccess(
      { $executeRaw: vi.fn().mockRejectedValue(Error("write failed")) } as never,
      { id: "m", tenantId: "t", userId: "u" },
    ),
  ).rejects.toThrow("write failed");
});
