import "reflect-metadata";
import { describe, it, expect, vi } from "vitest";
import { RolesController } from "./roles.controller";
import { UsersController } from "../users/users.controller";
import type { AuthenticatedUser } from "../auth/auth.types";
const actor: AuthenticatedUser = {
  userId: "editor",
  tenantId: "22222222-2222-4222-8222-222222222222",
  membershipId: "m",
  roleId: "editor-role",
  roleKey: "custom",
  platformRole: "USER",
  surface: "tenant",
  permissions: ["roles.create", "roles.update", "users.create", "users.update"],
  assignedPermissionIds: ["roles.create", "roles.update", "users.create", "users.update"],
};
const permissions = [{ permissionId: "central.access" }, { permissionId: "platform.tenants.read" }];
describe("Central permission delegation regression", () => {
  it("rejects granting a forged Central permission from a customer administrator", async () => {
    const tx = vi.fn();
    const db = { platformSetting: { findMany: vi.fn().mockResolvedValue([]) }, $transaction: tx };
    const controller = new RolesController(db as never, {} as never);
    await expect(
      controller.create(
        { name: "Forbidden", permissionIds: permissions.map((p) => p.permissionId) } as never,
        { ...actor, roleKey: "tenant_admin" },
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(tx).not.toHaveBeenCalled();
  });
  it.each([true, false])(
    "rejects changing Central role activity to %s without Central grants",
    async (active) => {
      const tx = vi.fn();
      const db = {
        role: {
          findFirst: vi.fn().mockResolvedValue({
            id: "target",
            key: "central_reader",
            name: "Central reader",
            active: !active,
            permissions,
            metadata: {},
          }),
        },
        $transaction: tx,
      };
      const controller = new RolesController(db as never, {} as never);
      await expect(controller.update("target", { active }, actor)).rejects.toMatchObject({
        status: 403,
      });
      expect(tx).not.toHaveBeenCalled();
    },
  );
  it("does not let user management assign an existing Central role to another user", async () => {
    const db = {
      role: {
        findFirst: vi.fn().mockResolvedValue({
          id: "target",
          key: "central_reader",
          active: true,
          permissions,
          metadata: {},
        }),
      },
    };
    const controller = new UsersController(db as never, {} as never);
    await expect(
      (
        controller as unknown as {
          assertAssignableRole(roleId: string, current: AuthenticatedUser): Promise<void>;
        }
      ).assertAssignableRole("target", actor),
    ).rejects.toMatchObject({ status: 403 });
  });
  it("does not let an impersonated administrator assign Central authority", async () => {
    const db = {
      role: {
        findFirst: vi.fn().mockResolvedValue({
          id: "target",
          key: "central_reader",
          active: true,
          permissions,
          metadata: {},
        }),
      },
    };
    const controller = new UsersController(db as never, {} as never);
    await expect(
      (
        controller as unknown as {
          assertAssignableRole(id: string, actor: AuthenticatedUser): Promise<void>;
        }
      ).assertAssignableRole("target", {
        ...actor,
        roleKey: "tenant_admin",
        impersonationSessionId: "imp",
      }),
    ).rejects.toMatchObject({ status: 403 });
  });
  it("does not let user management take over Central credentials without equivalent grants", async () => {
    const db = {
      platformSetting: {
        findMany: vi
          .fn()
          .mockResolvedValue([
            { key: "root_tenant_registry", value: { tenantId: actor.tenantId } },
          ]),
      },
      role: {
        findFirst: vi.fn().mockResolvedValue({ key: "central_reader", active: true, permissions }),
      },
    };
    const controller = new UsersController(db as never, {} as never);
    await expect(
      (
        controller as unknown as {
          assertCentralAccountAuthority(
            db: unknown,
            id: string,
            dto: { password: string },
            actor: AuthenticatedUser,
          ): Promise<void>;
        }
      ).assertCentralAccountAuthority(db, "target", { password: "Disposable@test" }, actor),
    ).rejects.toMatchObject({ status: 403 });
  });
  it("rechecks a concurrent promotion to Central under the tenant lock before changing role activity", async () => {
    const base = {
      id: "target",
      key: "custom",
      name: "Custom",
      active: true,
      metadata: {},
      permissions: [],
    };
    const update = vi.fn();
    const tx = {
      $queryRaw: vi.fn(),
      platformSetting: {
        findMany: vi
          .fn()
          .mockResolvedValue([
            { key: "root_tenant_registry", value: { tenantId: actor.tenantId } },
          ]),
      },
      role: { findFirst: vi.fn().mockResolvedValue({ ...base, permissions }), update },
    };
    const prisma = {
      role: { findFirst: vi.fn().mockResolvedValue(base) },
      $transaction: vi.fn(async (callback: (db: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const controller = new RolesController(prisma as never, {} as never);
    await expect(controller.update("target", { active: false }, actor)).rejects.toMatchObject({
      status: 403,
    });
    expect(tx.$queryRaw).toHaveBeenCalledOnce();
    expect(tx.role.findFirst).toHaveBeenCalledOnce();
    expect(update).not.toHaveBeenCalled();
  });
});
