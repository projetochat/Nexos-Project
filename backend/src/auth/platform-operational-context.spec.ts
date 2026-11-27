import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import { JwtService } from "@nestjs/jwt";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { AuthService } from "./auth.service";
import type { AuthenticatedUser, JwtPayload } from "./auth.types";
import { JwtAuthGuard } from "./jwt-auth.guard";
import { PlatformAuthGuard } from "../platform/platform-auth.guard";
import { PLATFORM_PERMISSIONS_KEY } from "../platform/platform-auth.decorator";
import { PlatformOperationalContextController } from "./platform-operational-context.controller";

const rootId = "22222222-2222-4222-8222-222222222222";
const current = {
  userId: "central-user",
  tenantId: "",
  membershipId: "",
  roleId: "",
  roleKey: "platform_admin",
  platformRole: "ADMIN",
  surface: "platform",
  sid: "parent-session",
} as AuthenticatedUser;
const ownMembership = {
  id: "root-membership",
  tenantId: rootId,
  userId: current.userId,
  roleId: "root-role",
  status: "ACTIVE",
  role: {
    id: "root-role",
    key: "agent",
    active: true,
    permissions: [{ permissionId: "contacts.read" }],
  },
  tenant: { id: rootId, name: "Root", slug: "root", status: "ACTIVE", featureOverrides: {} },
  user: {
    id: current.userId,
    platformRole: "ADMIN",
    status: "ACTIVE",
    name: "Central",
    email: "central@example.invalid",
  },
};
function setup(options: { root?: string; parent?: boolean; membership?: boolean } = {}) {
  const parent = { id: "parent-session", expiresAt: new Date(Date.now() + 600_000) };
  const authSession = {
    findFirst: vi.fn().mockResolvedValue(options.parent === false ? null : parent),
    create: vi.fn().mockResolvedValue({ id: "derived-session" }),
  };
  const tenantMembership = {
    findUnique: vi.fn().mockResolvedValue({ lastAccessAt: new Date("2026-11-17T20:46:00Z") }),
    findFirst: vi.fn().mockResolvedValue(options.membership === false ? null : ownMembership),
  };
  const tx = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    authSession,
    tenantMembership,
    tenantSubscription: {
      findFirst: vi
        .fn()
        .mockResolvedValue({ featuresSnapshot: { chat: false, tickets: false, campaigns: false } }),
    },
    platformAuditLog: { create: vi.fn().mockResolvedValue({ id: "audit" }) },
  };
  const prisma = {
    ...tx,
    platformSetting: { findUnique: vi.fn().mockResolvedValue(null) },
    $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
  };
  const config = {
    get: vi.fn((key: string) =>
      key === "TRIXUS_ROOT_TENANT_ID"
        ? (options.root ?? rootId)
        : ["JWT_SECRET", "JWT_REFRESH_SECRET"].includes(key)
          ? "x".repeat(40)
          : undefined,
    ),
  };
  const jwt = new JwtService();
  return {
    service: new AuthService(prisma as never, jwt, config as never),
    prisma,
    tx,
    parent,
    jwt,
  };
}
function childPayload(extra: Partial<JwtPayload> = {}): JwtPayload {
  return {
    sub: current.userId,
    tenantId: rootId,
    membershipId: ownMembership.id,
    roleId: ownMembership.roleId,
    roleKey: "agent",
    platformRole: "ADMIN",
    surface: "tenant",
    aud: "trixus-tenant",
    typ: "access",
    sid: "derived-session",
    parentSessionId: "parent-session",
    ...extra,
  };
}

describe("Platform operational context", () => {
  it("keeps both authentication boundaries and a central read permission", () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, PlatformOperationalContextController)).toEqual([
      JwtAuthGuard,
      PlatformAuthGuard,
    ]);
    expect(
      Reflect.getMetadata(
        PLATFORM_PERMISSIONS_KEY,
        PlatformOperationalContextController.prototype.operationalContext,
      ),
    ).toEqual(["platform.tenants.read"]);
  });
  it.each(["", "not-a-uuid"])(
    "does not resolve a root from its name when config is %s",
    async (root) => {
      const f = setup({ root });
      await expect(f.service.operationalContext(current)).rejects.toMatchObject({
        response: {
          code: root ? "ROOT_TENANT_CONFIGURATION_INVALID" : "ROOT_TENANT_NOT_CONFIGURED",
        },
      });
      expect(f.prisma.$transaction).not.toHaveBeenCalled();
    },
  );
  it.each([
    { surface: "tenant", tenantId: rootId, membershipId: "m", roleKey: "tenant_admin" },
    { platformRole: "USER" },
    { sid: undefined },
    { portalAccessId: "portal" },
    { impersonationSessionId: "impersonation" },
  ])("refuses an untrusted or substituted central context %o", async (override) => {
    const f = setup();
    await expect(
      f.service.operationalContext({ ...current, ...override } as AuthenticatedUser),
    ).rejects.toMatchObject({ response: { code: "PLATFORM_CONTEXT_REQUIRED" } });
    expect(f.prisma.$transaction).not.toHaveBeenCalled();
  });
  it("does not issue credentials for a revoked/expired or noncentral parent", async () => {
    const f = setup({ parent: false });
    await expect(f.service.operationalContext(current)).rejects.toThrow("Sessão central expirada");
    expect(f.tx.authSession.create).not.toHaveBeenCalled();
    expect(f.tx.authSession.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: current.sid,
          userId: current.userId,
          tenantId: null,
          membershipId: null,
          parentSessionId: null,
          revokedAt: null,
          expiresAt: { gt: expect.any(Date) },
          user: { status: "ACTIVE", platformRole: { not: "USER" } },
        }),
      }),
    );
  });
  it("requires an active own membership in the configured active root, never another tenant", async () => {
    const f = setup({ membership: false });
    await expect(f.service.operationalContext(current)).rejects.toMatchObject({
      response: { code: "ROOT_MEMBERSHIP_REQUIRED" },
    });
    expect(f.tx.tenantMembership.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: rootId,
          userId: current.userId,
          status: "ACTIVE",
          role: { active: true, key: { not: "customer_portal" } },
          user: { status: "ACTIVE", platformRole: { not: "USER" } },
          tenant: { status: { in: ["ACTIVE", "TRIAL"] } },
        },
      }),
    );
    expect(f.tx.authSession.create).not.toHaveBeenCalled();
  });
  it("issues a separate tenant audience with the actual operational profile and linked lifetime", async () => {
    const f = setup();
    const result = await f.service.operationalContext(current);
    expect(f.jwt.decode(result.accessToken)).toMatchObject({
      sub: current.userId,
      tenantId: rootId,
      membershipId: ownMembership.id,
      roleKey: "agent",
      surface: "tenant",
      aud: "trixus-tenant",
      sid: "derived-session",
      typ: "access",
    });
    expect(f.jwt.decode(result.refreshToken)).toMatchObject({
      aud: "trixus-tenant",
      sid: "derived-session",
      typ: "refresh",
    });
    expect(result.permissions).toEqual(["contacts.read"]);
    expect(f.tx.authSession.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: current.userId,
          tenantId: rootId,
          membershipId: ownMembership.id,
          parentSessionId: current.sid,
          expiresAt: f.parent.expiresAt,
        }),
      }),
    );
    expect(f.tx.platformAuditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: "auth.root.operational_context" }),
      }),
    );
    expect(result.user.roleKey).not.toBe("platform_admin");
  });
  it("revoking the parent invalidates an already issued child access token", async () => {
    const f = setup();
    f.tx.authSession.findFirst
      .mockResolvedValueOnce({ id: "derived-session", parentSessionId: "parent-session" } as never)
      .mockResolvedValueOnce(null);
    await expect(f.service.assertAccessSession(childPayload())).rejects.toThrow(
      "Sessão central expirada",
    );
  });
  it("checks the parent during refresh before issuing another access token", async () => {
    const f = setup();
    const result = await f.service.operationalContext(current);
    f.tx.authSession.findFirst
      .mockResolvedValueOnce({ id: "derived-session", parentSessionId: "parent-session" } as never)
      .mockResolvedValueOnce(null);
    await expect(f.service.refresh(result.refreshToken)).rejects.toThrow("Sessão central expirada");
  });
  it("refreshes a valid derived context without dropping its parent binding", async () => {
    const f = setup();
    const result = await f.service.operationalContext(current);
    f.tx.authSession.findFirst
      .mockResolvedValueOnce({ id: "derived-session", parentSessionId: "parent-session" } as never)
      .mockResolvedValueOnce(f.parent);
    const refreshed = await f.service.refresh(result.refreshToken);
    expect(f.jwt.decode(refreshed.accessToken)).toMatchObject({
      aud: "trixus-tenant",
      surface: "tenant",
      parentSessionId: "parent-session",
      sid: "derived-session",
      tenantId: rootId,
      sub: current.userId,
    });
  });
  it("rejects substitution of the persisted parent and derived tokens without a session", async () => {
    const f = setup();
    f.tx.authSession.findFirst.mockResolvedValue({
      id: "derived-session",
      parentSessionId: "another-parent",
    } as never);
    await expect(f.service.assertAccessSession(childPayload())).rejects.toThrow(
      "Contexto operacional inválido",
    );
    await expect(f.service.assertAccessSession(childPayload({ sid: undefined }))).rejects.toThrow(
      "Sessão expirada",
    );
  });
  it("rejects a derived child if root configuration changes", async () => {
    const f = setup({ root: "33333333-3333-4333-8333-333333333333" });
    f.tx.authSession.findFirst.mockResolvedValue({
      id: "derived-session",
      parentSessionId: "parent-session",
    } as never);
    await expect(f.service.assertAccessSession(childPayload())).rejects.toThrow(
      "Contexto operacional inválido",
    );
    expect(f.tx.authSession.findFirst).toHaveBeenCalledOnce();
  });
  it("keeps ordinary persisted tenant sessions independent of root configuration", async () => {
    const f = setup({ root: "" });
    f.tx.authSession.findFirst.mockResolvedValue({
      id: "normal-session",
      parentSessionId: null,
    } as never);
    await expect(
      f.service.assertAccessSession(childPayload({ parentSessionId: undefined })),
    ).resolves.toBeUndefined();
    expect(f.tx.authSession.findFirst).toHaveBeenCalledOnce();
    expect(f.tx.authSession.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ select: { id: true } }),
    );
  });
});
