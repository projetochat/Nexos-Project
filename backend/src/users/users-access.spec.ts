import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { PermissionsGuard } from "../auth/permissions.guard";
import { UsersController } from "./users.controller";
import { AuthController } from "../auth/auth.controller";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";

describe("profile and company session enforcement", () => {
  it("revalidates the session on /auth/me", () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, AuthController.prototype.me) ?? [];
    expect(guards).toContain(JwtAuthGuard);
    expect(guards).not.toContain(PermissionsGuard);
  });
  for (const method of [
    "me",
    "updateMyProfile",
    "company",
    "updateCompany",
    "financial",
    "myChatDepartmentPreferences",
    "saveMyChatDepartmentPreferences",
  ] as const) {
    it(`revalidates membership on ${method}`, () => {
      const guards = [
        ...(Reflect.getMetadata(GUARDS_METADATA, UsersController) ?? []),
        ...(Reflect.getMetadata(GUARDS_METADATA, UsersController.prototype[method]) ?? []),
      ];
      expect(guards).toContain(PermissionsGuard);
    });
  }
  function setup(membership: unknown, iatMs = 100) {
    const query = vi.fn().mockResolvedValue(membership);
    const user = { userId: "u", tenantId: "t", membershipId: "m", iatMs, surface: "tenant" };
    const guard = new PermissionsGuard(
      { getAllAndOverride: () => undefined } as never,
      {
        tenantMembership: { findFirst: query },
        tenantSubscription: {
          findFirst: vi.fn().mockResolvedValue({ featuresSnapshot: { chat: true } }),
        },
      } as never,
    );
    const context = {
      getHandler() {},
      getClass() {},
      switchToHttp: () => ({ getRequest: () => ({ user, originalUrl: "/api/me", params: {} }) }),
    };
    return { guard, context, query, user };
  }
  it("rejects inactive membership even without individual permission metadata", async () => {
    const { guard, context, query } = setup(null);
    await expect(guard.canActivate(context as never)).rejects.toThrow("Membership inativa");
    expect(query).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: "ACTIVE",
          user: { status: "ACTIVE" },
          tenant: { status: { in: ["ACTIVE", "TRIAL"] } },
        }),
      }),
    );
  });
  it("rejects a platform session in the tenant permissions guard", async () => {
    const query = vi.fn().mockResolvedValue({ platformRole: "ADMIN" });
    const user = {
      userId: "owner",
      tenantId: "",
      membershipId: "",
      platformRole: "ADMIN",
      surface: "platform",
    };
    const guard = new PermissionsGuard(
      { getAllAndOverride: () => undefined } as never,
      { user: { findFirst: query } } as never,
    );
    const context = {
      getHandler() {},
      getClass() {},
      switchToHttp: () => ({
        getRequest: () => ({ user, originalUrl: "/api/auth/me", params: {} }),
      }),
    };
    await expect(guard.canActivate(context as never)).rejects.toThrow(
      "Esta sessão não pertence à superfície de atendimento",
    );
    expect(query).not.toHaveBeenCalled();
  });
  it("rejects revoked session without individual permission metadata", async () => {
    const { guard, context } = setup({ tenant: { authRevokedAt: new Date(200) } });
    await expect(guard.canActivate(context as never)).rejects.toThrow("Sessão revogada");
  });
  it("refreshes the instance scope and assigned permissions", async () => {
    const { guard, context, user } = setup({
      roleId: "r",
      tenant: {},
      role: {
        key: "agent",
        metadata: { connectionIds: ["c1"], departmentIds: ["d1"] },
        permissions: [{ permissionId: "messages.send" }],
      },
    });
    await expect(guard.canActivate(context as never)).resolves.toBe(true);
    expect(user).toMatchObject({
      roleKey: "agent",
      connectionIds: ["c1"],
      chatDepartmentIds: ["d1"],
      permissions: ["messages.send"],
    });
  });
});
