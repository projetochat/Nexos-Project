import type { Prisma } from "../generated/prisma";
import { describe, it, expect, vi } from "vitest";
import {
  readOriginalTenantAdministrator,
  canAssignAdministratorProfile,
  claimOriginalTenantAdministrator,
  assertOriginalAdministratorInvitationSender,
} from "./original-tenant-administrator";
const actor = {
  surface: "tenant",
  tenantId: "tenant",
  membershipId: "original",
  userId: "user",
  sid: "session",
  roleKey: "tenant_admin",
  iatMs: Date.now(),
} as never;
const marker = { version: 1, tenantId: "tenant", membershipId: "original", userId: "user" };
function setup(saved: unknown = null) {
  const membership = {
    id: "original",
    tenantId: "tenant",
    userId: "user",
    status: "ACTIVE",
    user: { status: "ACTIVE" },
    role: { key: "tenant_admin", active: true },
    tenant: { authRevokedAt: null },
  };
  const db = {
    platformSetting: {
      findUnique: vi.fn().mockResolvedValue(saved === null ? null : { value: saved }),
    },
    tenantMembership: {
      findMany: vi.fn().mockResolvedValue([membership]),
      findFirst: vi.fn().mockResolvedValue(membership),
    },
    authSession: { findFirst: vi.fn().mockResolvedValue({ id: "session" }) },
    $queryRaw: vi.fn().mockResolvedValue([{ marker }]),
  };
  return { db, membership };
}
describe("original-only administrator assignment", () => {
  it("reads a unique administrator without claiming on capability lookup", async () => {
    const { db } = setup();
    expect(await canAssignAdministratorProfile(db as never, actor)).toBe(true);
    expect(db.$queryRaw).not.toHaveBeenCalled();
    expect(db.tenantMembership.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenantId: "tenant", role: { key: "tenant_admin" } } }),
    );
  });
  it("counts inactive administrators too and refuses to elect their replacement", async () => {
    const { db, membership } = setup();
    db.tenantMembership.findMany.mockResolvedValue([
      membership,
      { ...membership, id: "old", status: "SUSPENDED" },
    ]);
    expect(await canAssignAdministratorProfile(db as never, actor)).toBe(false);
  });
  it("only claims the same original through the fixed SQL function", async () => {
    const { db } = setup();
    expect(await claimOriginalTenantAdministrator(db as never, actor)).toEqual(marker);
    const sql = db.$queryRaw.mock.calls[0][0] as Prisma.Sql;
    expect(sql.sql).toContain("public.claim_original_tenant_administrator");
    expect(sql.values).toEqual(["tenant", "original", "user"]);
  });
  it.each([
    { ...marker, version: 2 },
    { ...marker, tenantId: "other" },
    { ...marker, extra: true },
    "invalid",
  ])("never falls back from malformed marker %j", async (saved) => {
    const { db } = setup(saved);
    await expect(readOriginalTenantAdministrator(db as never, "tenant")).rejects.toMatchObject({
      status: 403,
    });
    expect(db.tenantMembership.findMany).not.toHaveBeenCalled();
  });
  it("rejects a stale marker instead of selecting another administrator", async () => {
    const { db } = setup(marker);
    db.tenantMembership.findFirst.mockResolvedValue(null as never);
    await expect(readOriginalTenantAdministrator(db as never, "tenant")).rejects.toMatchObject({
      status: 403,
    });
  });
  it.each([
    { portalAccessId: "portal" },
    { impersonationSessionId: "imp" },
    { parentSessionId: "parent" },
    { surface: "platform" },
    { membershipId: "secondary", userId: "second" },
  ])("rejects nonoriginal/alternate context %j", async (patch) => {
    const { db } = setup(marker);
    expect(await canAssignAdministratorProfile(db as never, { ...actor, ...patch })).toBe(false);
  });
  it("rejects revoked sessions and stale membership activity", async () => {
    const { db } = setup(marker);
    db.authSession.findFirst.mockResolvedValue(null as never);
    expect(await canAssignAdministratorProfile(db as never, actor)).toBe(false);
  });
  it("requires a persisted marker and active original sender at secondary invitation acceptance", async () => {
    const x = setup();
    await expect(
      assertOriginalAdministratorInvitationSender(x.db as never, "tenant", "original"),
    ).rejects.toMatchObject({ status: 403 });
    const y = setup(marker);
    await expect(
      assertOriginalAdministratorInvitationSender(y.db as never, "tenant", "secondary"),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      assertOriginalAdministratorInvitationSender(y.db as never, "tenant", "original"),
    ).resolves.toEqual(marker);
  });
});
