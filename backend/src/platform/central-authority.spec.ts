import "reflect-metadata";
import { afterEach, describe, expect, it, vi } from "vitest";
import { assertCentralAuthority } from "../auth/central-authority";
import { PlatformAuthGuard } from "./platform-auth.guard";
import { moduleAwarePermissions } from "../auth/effective-permissions";
import { CENTRAL_PERMISSIONS } from "../auth/central-permissions";
import type { AuthenticatedUser } from "../auth/auth.types";
const rootId = "22222222-2222-4222-8222-222222222222";
const actor: AuthenticatedUser = {
  userId: "u",
  tenantId: rootId,
  membershipId: "m",
  roleId: "r",
  roleKey: "reader",
  platformRole: "USER",
  surface: "tenant",
  sid: "s",
  iatMs: Date.now(),
};
function fixture(ids = ["central.access", "platform.tenants.read"]) {
  const membership = {
    id: "m",
    roleId: "r",
    tenant: { authRevokedAt: null as Date | null },
    role: {
      id: "r",
      key: "reader",
      active: true,
      permissions: ids.map((permissionId) => ({ permissionId })),
    },
  };
  const db = {
    platformSetting: {
      findMany: vi
        .fn()
        .mockResolvedValue([{ key: "root_tenant_registry", value: { tenantId: rootId } }]),
    },
    authSession: { findFirst: vi.fn().mockResolvedValue({ id: "s" }) },
    tenantMembership: { findFirst: vi.fn().mockResolvedValue(membership) },
    impersonationSession: { findFirst: vi.fn().mockResolvedValue(null) },
    tenantSubscription: { findFirst: vi.fn().mockResolvedValue(null) },
  };
  return { db, membership };
}
afterEach(() => vi.unstubAllEnvs());
describe("Central Root authority", () => {
  it("accepts an ordinary global USER only with active Root/profile/session grants", async () => {
    const { db } = fixture();
    const result = await assertCentralAuthority(db as never, actor);
    expect(result.centralPermissions).toEqual(["central.access", "platform.tenants.read"]);
    expect(db.authSession.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: rootId,
          membershipId: "m",
          revokedAt: null,
          parentSessionId: null,
        }),
      }),
    );
    expect(db.tenantMembership.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ select: expect.objectContaining({ id: true, roleId: true }) }),
    );
  });
  it.each([
    { surface: "platform", tenantId: "", membershipId: "" },
    { portalAccessId: "portal" },
    { impersonationSessionId: "imp" },
    { parentSessionId: "parent" },
  ])("rejects alternate contexts before Root access: %j", async (patch) => {
    const { db } = fixture();
    await expect(
      assertCentralAuthority(db as never, { ...actor, ...patch } as AuthenticatedUser),
    ).rejects.toMatchObject({ status: 403 });
    expect(db.platformSetting.findMany).not.toHaveBeenCalled();
  });
  it("rejects a customer tenant even with forged admin/profile grants", async () => {
    const { db } = fixture([...CENTRAL_PERMISSIONS]);
    await expect(
      assertCentralAuthority(db as never, {
        ...actor,
        tenantId: "33333333-3333-4333-8333-333333333333",
        platformRole: "ADMIN",
        roleKey: "tenant_admin",
      }),
    ).rejects.toMatchObject({ response: { code: "CENTRAL_ROOT_REQUIRED" } });
    expect(db.authSession.findFirst).not.toHaveBeenCalled();
  });
  it("fails closed when Root is not configured", async () => {
    const { db } = fixture();
    db.platformSetting.findMany.mockResolvedValue([]);
    await expect(assertCentralAuthority(db as never, actor)).rejects.toMatchObject({ status: 403 });
  });
  it.each(["session", "membership", "profile", "revocation", "grant"])(
    "rejects changed %s with the old token",
    async (mode) => {
      const { db, membership } = fixture();
      if (mode === "session") db.authSession.findFirst.mockResolvedValue(null);
      if (mode === "membership") db.tenantMembership.findFirst.mockResolvedValue(null);
      if (mode === "profile") membership.role.active = false;
      if (mode === "revocation") membership.tenant.authRevokedAt = new Date(actor.iatMs! + 1000);
      if (mode === "grant") membership.role.permissions = [];
      await expect(assertCentralAuthority(db as never, actor)).rejects.toThrow();
    },
  );
  it("does not let a read-only profile mutate tenants", async () => {
    const { db } = fixture();
    const guard = new PlatformAuthGuard(
      { getAllAndOverride: () => ["platform.tenants.update"] } as never,
      db as never,
    );
    const request = { user: { ...actor } };
    await expect(
      guard.canActivate({
        getHandler() {},
        getClass() {},
        switchToHttp: () => ({ getRequest: () => request }),
      } as never),
    ).rejects.toMatchObject({ response: { code: "PLATFORM_PERMISSION_DENIED" } });
  });
  it("does not infer authority from global ADMIN", async () => {
    const { db } = fixture([]);
    await expect(
      assertCentralAuthority(db as never, { ...actor, platformRole: "ADMIN" }),
    ).rejects.toMatchObject({ response: { code: "CENTRAL_PERMISSION_DENIED" } });
  });
  it("grants Root administrator the Central catalog without giving it to customer administrators", async () => {
    const { db } = fixture();
    const role = { key: "tenant_admin", active: true, permissions: [] };
    const root = await moduleAwarePermissions(db as never, rootId, {}, role);
    const customer = await moduleAwarePermissions(
      db as never,
      "33333333-3333-4333-8333-333333333333",
      {},
      role,
    );
    expect(CENTRAL_PERMISSIONS.every((p) => root.includes(p))).toBe(true);
    expect(customer.some((p) => p === "central.access" || p.startsWith("platform."))).toBe(false);
  });
  it("filters forged persisted Central permissions outside Root", async () => {
    const { db } = fixture();
    const permissions = await moduleAwarePermissions(
      db as never,
      "33333333-3333-4333-8333-333333333333",
      {},
      {
        key: "custom",
        permissions: [
          { permissionId: "central.access" },
          { permissionId: "platform.tenants.update" },
        ],
      },
    );
    expect(permissions).toEqual([]);
  });
});

describe("Root table dictionary grant", () => {
  function guarded(db: ReturnType<typeof fixture>["db"], user = actor) {
    const request = { user: { ...user } };
    const guard = new PlatformAuthGuard(
      { getAllAndOverride: () => ["platform.table_dictionary.read"] } as never,
      db as never,
    );
    return guard.canActivate({
      getHandler() {},
      getClass() {},
      switchToHttp: () => ({ getRequest: () => request }),
    } as never);
  }
  it("requires the specific grant in addition to Central access", async () => {
    const { db } = fixture(["central.access", "platform.tenants.read"]);
    await expect(guarded(db)).rejects.toMatchObject({
      response: { code: "PLATFORM_PERMISSION_DENIED" },
    });
  });
  it("accepts only an active Root profile with the explicit grant", async () => {
    const { db } = fixture(["central.access", "platform.table_dictionary.read"]);
    await expect(guarded(db)).resolves.toBe(true);
  });
  it("keeps the full catalogue for the registered Root administrator", async () => {
    const { db, membership } = fixture([]);
    membership.role.key = "tenant_admin";
    await expect(guarded(db)).resolves.toBe(true);
  });
  it("does not authorize a forged customer tenant with that grant", async () => {
    const { db } = fixture(["central.access", "platform.table_dictionary.read"]);
    await expect(
      guarded(db, { ...actor, tenantId: "33333333-3333-4333-8333-333333333333" }),
    ).rejects.toMatchObject({ response: { code: "CENTRAL_ROOT_REQUIRED" } });
  });
  it.each([
    { portalAccessId: "portal" },
    { impersonationSessionId: "imp" },
    { parentSessionId: "parent" },
  ])("rejects alternate session %j", async (patch) => {
    const { db } = fixture(["central.access", "platform.table_dictionary.read"]);
    await expect(guarded(db, { ...actor, ...patch })).rejects.toMatchObject({ status: 403 });
  });
});
