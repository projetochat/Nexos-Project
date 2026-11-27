import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import { UsersController } from "./users.controller";

const current = {
  tenantId: "tenant-a",
  userId: "operator",
  membershipId: "operator-member",
  roleKey: "tenant_admin",
};
function member(platformRole = "ADMIN") {
  return {
    id: "member-a",
    tenantId: "tenant-a",
    userId: "central-user",
    roleId: "agent-role",
    status: "ACTIVE",
    presentationName: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    departments: [],
    role: { id: "agent-role", key: "agent", name: "Atendente" },
    user: {
      id: "central-user",
      name: "Central",
      email: "central@example.invalid",
      status: "ACTIVE",
      platformRole,
      avatarUrl: null,
      chatBackgroundMode: "IMAGE",
      keepSidebarCollapsed: false,
    },
  };
}
function setup(initialRole = "ADMIN", latestRole = initialRole) {
  const latest = member(latestRole);
  const userUpdate = vi.fn().mockResolvedValue(latest.user);
  const membershipUpdate = vi.fn().mockResolvedValue(latest);
  const tx = {
    $queryRaw: vi.fn(),
    user: { update: userUpdate },
    tenantMembership: {
      findFirst: vi.fn(async (q: { where: { userId?: string } }) =>
        q.where.userId ? null : latest,
      ),
      update: membershipUpdate,
      findUniqueOrThrow: vi.fn().mockResolvedValue(latest),
    },
  };
  const transaction = vi.fn(async (callback: (value: typeof tx) => unknown) => callback(tx));
  const prisma = {
    $transaction: transaction,
    tenantMembership: { findFirst: vi.fn().mockResolvedValue(member(initialRole)) },
  };
  return {
    controller: new UsersController(prisma as never, {} as never),
    userUpdate,
    membershipUpdate,
    transaction,
    tx,
  };
}
describe("tenant attendant administration protects platform identities", () => {
  const changes = [
    { email: "replacement@example.invalid" },
    { password: "dummy" },
    { status: "DISABLED" },
    { status: "ACTIVE" },
    { avatarUrl: null },
  ];
  it.each(changes)("rejects global changes before writes: %o", async (dto) => {
    const { controller, transaction, userUpdate } = setup();
    await expect(controller.update("member-a", dto as never, current as never)).rejects.toThrow(
      "não podem ser alterados pela gestão de atendentes",
    );
    expect(transaction).not.toHaveBeenCalled();
    expect(userUpdate).not.toHaveBeenCalled();
  });
  it.each(changes)("revalidates central authority after row locks: %o", async (dto) => {
    const { controller, transaction, userUpdate, membershipUpdate, tx } = setup("USER", "ADMIN");
    await expect(controller.update("member-a", dto as never, current as never)).rejects.toThrow(
      "não podem ser alterados pela gestão de atendentes",
    );
    expect(transaction).toHaveBeenCalledOnce();
    expect(tx.$queryRaw).toHaveBeenCalledTimes(3);
    expect(userUpdate).not.toHaveBeenCalled();
    expect(membershipUpdate).not.toHaveBeenCalled();
  });
  it("permits tenant-local membership updates without changing central identity", async () => {
    const { controller, userUpdate, membershipUpdate } = setup();
    await expect(
      controller.update("member-a", { membershipStatus: "ACTIVE" }, current as never),
    ).resolves.toMatchObject({ id: "member-a" });
    expect(membershipUpdate).toHaveBeenCalledOnce();
    expect(userUpdate).not.toHaveBeenCalled();
  });
  it("preserves the owner self-profile route", async () => {
    const own = member();
    const userUpdate = vi.fn().mockResolvedValue(own.user);
    const prisma = {
      tenantMembership: { findUniqueOrThrow: vi.fn().mockResolvedValue(own) },
      $transaction: vi.fn(async (callback: (value: unknown) => unknown) =>
        callback({ user: { update: userUpdate } }),
      ),
    };
    const controller = new UsersController(prisma as never, {} as never);
    await expect(
      controller.updateMyProfile({ avatarUrl: null }, {
        ...current,
        roleKey: "agent",
        membershipId: own.id,
        userId: own.userId,
      } as never),
    ).resolves.toMatchObject({ id: own.id });
    expect(userUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: own.userId },
        data: expect.objectContaining({ avatarUrl: null }),
      }),
    );
  });
});
