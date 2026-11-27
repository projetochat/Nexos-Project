import { expect, it, vi } from "vitest";
import { deleteTenantWithExclusiveLogins } from "./tenant-exclusive-login-cleanup.participant";
it("delegates only the selected tenant to the reviewed transactional routine", async () => {
  const tx = {
    $queryRaw: vi
      .fn()
      .mockResolvedValue([
        { result: { tenantId: "tenant-a", deletedUserIds: ["exclusive-user"] } },
      ]),
  };
  await expect(deleteTenantWithExclusiveLogins(tx as never, "tenant-a")).resolves.toEqual({
    tenantId: "tenant-a",
    deletedUserIds: ["exclusive-user"],
  });
  const sql = tx.$queryRaw.mock.calls[0][0];
  expect(sql.strings.join("")).toContain("public.delete_tenant_with_exclusive_logins(");
  expect(sql.values).toEqual(["tenant-a"]);
});
it("fails closed on an invalid receipt so the outer transaction cannot commit", async () => {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([{ result: { tenantId: "other", deletedUserIds: [] } }]),
  };
  await expect(deleteTenantWithExclusiveLogins(tx as never, "tenant-a")).rejects.toThrow(
    "TENANT_LOGIN_CLEANUP_RECEIPT_INVALID",
  );
});
it("propagates database/root/remaining-access failures without fallback deletion", async () => {
  const error = Error("ROOT_PROTECTED");
  const tx = { $queryRaw: vi.fn().mockRejectedValue(error) };
  await expect(deleteTenantWithExclusiveLogins(tx as never, "root")).rejects.toBe(error);
  expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
});
