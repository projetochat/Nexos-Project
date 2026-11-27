import { describe, it, expect, vi } from "vitest";
import { PlatformService } from "./platform.service";
function service(invoices: Array<{ status: string; released?: boolean }>) {
  const s = Object.create(PlatformService.prototype) as PlatformService;
  s.prisma = {
    tenantSubscription: {
      findUnique: vi.fn(async () => ({
        id: "sub",
        status: "AWAITING_FINANCE",
        tenantId: null,
        client: null,
        invoices,
      })),
    },
  };
  return s;
}
describe("financial activation boundary", () => {
  for (const status of ["PAID", "RELEASED"])
    it(`accepts ${status} without legacy released flag`, async () => {
      await expect(
        service([{ status, released: false }]).activateSubscription("sub", {}),
      ).rejects.toThrow("A assinatura não possui cliente vinculado.");
    });
  for (const status of ["OPEN", "OVERDUE", "VOID"])
    it(`rejects ${status} even with stale released flag`, async () => {
      await expect(
        service([{ status, released: true }]).activateSubscription("sub", {}),
      ).rejects.toThrow("A ativação exige uma fatura paga ou liberada.");
    });
  it("accepts an older paid invoice when the newest is pending", async () => {
    await expect(
      service([{ status: "OPEN" }, { status: "PAID" }]).activateSubscription("sub", {}),
    ).rejects.toThrow("A assinatura não possui cliente vinculado.");
  });
});
