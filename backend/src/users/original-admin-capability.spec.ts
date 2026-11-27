import "reflect-metadata";
import { describe, it, expect, vi } from "vitest";
vi.mock("../auth/effective-permissions", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  moduleAwarePermissions: vi.fn().mockResolvedValue(["users.create"]),
}));
import { UsersController } from "./users.controller";
const current = {
  surface: "tenant",
  tenantId: "tenant",
  membershipId: "original",
  userId: "user",
  sid: "session",
  roleKey: "tenant_admin",
  iatMs: Date.now(),
} as never;
function fixture() {
  const marker = { version: 1, tenantId: "tenant", membershipId: "original", userId: "user" };
  const member = {
    id: "original",
    tenantId: "tenant",
    userId: "user",
    status: "ACTIVE",
    roleId: "admin-role",
    role: { key: "tenant_admin", active: true, permissions: [] },
    user: { id: "user", status: "ACTIVE", name: "Original" },
    tenant: { id: "tenant", name: "Tenant", slug: "tenant", authRevokedAt: null },
    departments: [],
  };
  const db = {
    platformSetting: {
      findUnique: vi.fn().mockResolvedValue({ value: marker }),
      findMany: vi.fn().mockResolvedValue([]),
    },
    tenantMembership: {
      findUniqueOrThrow: vi.fn().mockResolvedValue(member),
      findFirst: vi.fn().mockResolvedValue(member),
    },
    authSession: { findFirst: vi.fn().mockResolvedValue({ id: "session" }) },
  };
  return { db, controller: new UsersController(db as never, {} as never) };
}
describe("/me original administrator capability contract", () => {
  it("exposes read-only authority under capabilities, never user", async () => {
    const x = fixture();
    const result = await x.controller.me(current);
    expect(result.capabilities.canAssignAdministratorProfile).toBe(true);
    expect(result.user).not.toHaveProperty("canAssignAdministratorProfile");
  });
  it.each([
    { membershipId: "secondary", userId: "second" },
    { portalAccessId: "portal" },
    { impersonationSessionId: "imp" },
    { parentSessionId: "parent" },
  ])("denies secondary or alternate context %j", async (patch) => {
    const x = fixture();
    const result = await x.controller.me({ ...current, ...patch });
    expect(result.capabilities.canAssignAdministratorProfile).toBe(false);
  });
});
