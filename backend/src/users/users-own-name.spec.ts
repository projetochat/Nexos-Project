import "reflect-metadata";
import { describe, it, expect, vi } from "vitest";
import { UsersController } from "./users.controller";
function setup(roleKey = "tenant_admin") {
  const member = {
    id: "member",
    userId: "user",
    tenantId: "tenant",
    presentationName: null,
    role: { key: roleKey },
    departments: [],
    user: { name: "Original", chatBackgroundMode: "IMAGE" },
  };
  const update = vi.fn(),
    globalUpdate = vi.fn();
  const prisma = {
    tenantMembership: { findUniqueOrThrow: vi.fn().mockResolvedValue(member) },
    $transaction: vi.fn(
      async <T>(
        cb: (transaction: {
          user: { update: typeof globalUpdate };
          tenantMembership: { update: typeof update };
        }) => Promise<T>,
      ) => cb({ user: { update: globalUpdate }, tenantMembership: { update } }),
    ),
  };
  const controller = new UsersController(prisma as never, {} as never);
  return {
    controller,
    update,
    globalUpdate,
    current: { membershipId: "member", userId: "user", tenantId: "tenant", roleKey },
    prisma,
  };
}
describe("own tenant administrator name", () => {
  it("updates only the current membership presentation name", async () => {
    const x = setup();
    await x.controller.updateMyProfile({ name: " Novo nome " }, x.current as never);
    expect(x.update).toHaveBeenCalledWith({
      where: { id: "member" },
      data: { presentationName: "Novo nome" },
    });
    expect(x.globalUpdate.mock.calls[0][0].data).not.toHaveProperty("name");
  });
  it.each(["agent", "supervisor"])("denies name writes for %s before transaction", async (role) => {
    const x = setup(role);
    await expect(
      x.controller.updateMyProfile({ name: "Outro" }, x.current as never),
    ).rejects.toThrow("Somente o Administrador");
    expect(x.prisma.$transaction).not.toHaveBeenCalled();
  });
  it("rejects impersonation", async () => {
    const x = setup();
    await expect(
      x.controller.updateMyProfile({ name: "Outro" }, {
        ...x.current,
        impersonationSessionId: "impersonation",
      } as never),
    ).rejects.toThrow("Somente o Administrador");
    expect(x.prisma.$transaction).not.toHaveBeenCalled();
  });
  it("rejects an empty name", async () => {
    const x = setup();
    await expect(x.controller.updateMyProfile({ name: " " }, x.current as never)).rejects.toThrow(
      "Informe o nome",
    );
    expect(x.update).not.toHaveBeenCalled();
  });
  it("rejects a stale administrator role", async () => {
    const x = setup("agent");
    await expect(
      x.controller.updateMyProfile({ name: "Outro" }, {
        ...x.current,
        roleKey: "tenant_admin",
      } as never),
    ).rejects.toThrow("Somente o Administrador");
  });
});
