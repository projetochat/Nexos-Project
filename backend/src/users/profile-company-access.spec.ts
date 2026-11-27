import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import { UsersController } from "./users.controller";
describe("company and financial profile administration", () => {
  it.each(["company", "financial", "plan"] as const)(
    "rejects another administrator at %s",
    async (method) => {
      const db = {
        platformSetting: {
          findUnique: vi.fn().mockResolvedValue({
            value: {
              version: 1,
              tenantId: "tenant",
              membershipId: "master",
              userId: "master-user",
            },
          }),
        },
        tenantMembership: {
          findFirst: vi.fn().mockResolvedValue({ role: { key: "tenant_admin" } }),
        },
        tenant: { findUniqueOrThrow: vi.fn() },
        invoice: { findMany: vi.fn() },
      };
      const controller = new UsersController(db as never, {} as never);
      await expect(
        controller[method]({
          roleKey: "tenant_admin",
          tenantId: "tenant",
          membershipId: "other",
          userId: "other",
          surface: "tenant",
          sid: "session",
        } as never),
      ).rejects.toThrow();
      expect(db.invoice.findMany).not.toHaveBeenCalled();
      expect(db.tenant.findUniqueOrThrow).not.toHaveBeenCalled();
    },
  );
  it.each(["company", "financial", "plan"] as const)(
    "rejects a common profile at %s before database reads",
    async (method) => {
      const db = { tenant: { findUniqueOrThrow: vi.fn() }, invoice: { findMany: vi.fn() } };
      const controller = new UsersController(db as never, {} as never, {} as never);
      await expect(
        controller[method]({ roleKey: "agent", tenantId: "tenant" } as never),
      ).rejects.toThrow("Administrador");
      expect(db.tenant.findUniqueOrThrow).not.toHaveBeenCalled();
      expect(db.invoice.findMany).not.toHaveBeenCalled();
    },
  );
  it("preserves tenant-scoped financial reads only for the original master", async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const controller = new UsersController(
      {
        invoice: { findMany },
        platformSetting: {
          findUnique: vi.fn().mockResolvedValue({
            value: { version: 1, tenantId: "tenant", membershipId: "master", userId: "user" },
          }),
        },
        tenantMembership: {
          findFirst: vi.fn().mockResolvedValue({
            id: "master",
            role: { key: "tenant_admin" },
            tenant: { authRevokedAt: null },
          }),
        },
        authSession: { findFirst: vi.fn().mockResolvedValue({ id: "session" }) },
      } as never,
      {} as never,
      {} as never,
    );
    expect(
      await controller.financial({
        roleKey: "tenant_admin",
        tenantId: "tenant",
        membershipId: "master",
        userId: "user",
        surface: "tenant",
        sid: "session",
      } as never),
    ).toEqual([]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenantId: "tenant" } }),
    );
  });
});

it.each([
  { portalAccessId: "portal" },
  { surface: "customer_portal" },
  { impersonationSessionId: "impersonation" },
  { parentSessionId: "parent" },
  { revoked: true },
])("denies plan reads from an alternate or revoked context %j", async (patch) => {
  const subscriptionRead = vi.fn();
  const db = {
    platformSetting: {
      findUnique: vi.fn().mockResolvedValue({
        value: { version: 1, tenantId: "tenant", membershipId: "master", userId: "user" },
      }),
    },
    tenantMembership: {
      findFirst: vi.fn().mockResolvedValue({
        id: "master",
        role: { key: "tenant_admin" },
        tenant: { authRevokedAt: null },
      }),
    },
    authSession: {
      findFirst: vi.fn().mockResolvedValue("revoked" in patch ? null : { id: "session" }),
    },
    tenantSubscription: { findFirst: subscriptionRead },
  };
  const controller = new UsersController(db as never, {} as never);
  await expect(
    controller.plan({
      roleKey: "tenant_admin",
      tenantId: "tenant",
      membershipId: "master",
      userId: "user",
      surface: "tenant",
      sid: "session",
      ...patch,
    } as never),
  ).rejects.toThrow();
  expect(subscriptionRead).not.toHaveBeenCalled();
});
