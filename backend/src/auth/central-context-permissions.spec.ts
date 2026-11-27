import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import { PermissionsGuard } from "./permissions.guard";
import { CENTRAL_PERMISSIONS } from "./central-permissions";
const tenantId = "22222222-2222-4222-8222-222222222222";
describe("Central grants never cross operational contexts", () => {
  it.each([
    {},
    { impersonationSessionId: "imp", actorPlatformUserId: "actor" },
    { parentSessionId: "parent" },
  ])("masks Central outside a direct Root session: %j", async (patch) => {
    const request = {
      user: {
        userId: "u",
        tenantId,
        membershipId: "m",
        roleId: "r",
        roleKey: "tenant_admin",
        surface: "tenant",
        platformRole: "USER",
        ...patch,
      },
    };
    const db = {
      platformSetting: {
        findMany: vi.fn().mockResolvedValue([{ key: "root_tenant_registry", value: { tenantId } }]),
      },
      tenantMembership: {
        findFirst: vi.fn().mockResolvedValue({
          id: "m",
          tenantId,
          tenant: { authRevokedAt: null, featureOverrides: {} },
          role: { id: "r", key: "tenant_admin", active: true, permissions: [] },
        }),
      },
      impersonationSession: { findFirst: vi.fn().mockResolvedValue({ id: "imp" }) },
      tenantSubscription: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    const guard = new PermissionsGuard(
      { getAllAndOverride: () => ["roles.update"] } as never,
      db as never,
    );
    await guard.canActivate({
      getHandler() {},
      getClass() {},
      switchToHttp: () => ({ getRequest: () => request }),
    } as never);
    const permissions = (request.user as unknown as { permissions: string[] }).permissions;
    expect(permissions.includes("roles.update")).toBe(true);
    expect(CENTRAL_PERMISSIONS.some((p) => permissions.includes(p))).toBe(
      Object.keys(patch).length === 0,
    );
  });
});
