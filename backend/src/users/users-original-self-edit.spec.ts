import { describe, expect, it, vi } from "vitest";
import { UsersController } from "./users.controller";
const actor = {
  tenantId: "tenant",
  membershipId: "original",
  userId: "user",
  roleKey: "tenant_admin",
} as never;
const member = {
  id: "original",
  tenantId: "tenant",
  userId: "user",
  role: { id: "admin-role", key: "tenant_admin" },
};
function controller() {
  return new UsersController(
    {
      platformSetting: {
        findUnique: vi.fn().mockResolvedValue({
          value: { version: 1, tenantId: "tenant", membershipId: "original", userId: "user" },
        }),
      },
      tenantMembership: { findFirst: vi.fn().mockResolvedValue(member) },
    } as never,
    {} as never,
  );
}
describe("administrator hierarchy", () => {
  it("allows administrators to edit their own and other administrator records", async () => {
    const c = controller();
    await expect(c.assertMembershipEditable({} as never, member, actor)).resolves.toBeUndefined();
    await expect(
      c.assertMembershipEditable({} as never, { ...member, id: "another" }, actor),
    ).resolves.toBeUndefined();
  });
  it("does not allow common profiles to edit an administrator", async () => {
    await expect(
      controller().assertMembershipEditable({} as never, member, {
        ...actor,
        roleKey: "agent",
      } as never),
    ).rejects.toThrow("Somente administradores");
  });
  it.each([{ roleId: "agent-role" }, { status: "DISABLED" }, { membershipStatus: "SUSPENDED" }])(
    "preserves own profile and active access %j",
    (dto) => {
      expect(() => controller().assertSelfAccessPreserved(member, dto, actor)).toThrow();
    },
  );
  it("protects master deactivation and permits other administrator records", async () => {
    await expect(controller().assertMasterMembershipProtected(member)).rejects.toThrow("master");
    await expect(
      controller().assertMasterMembershipProtected({ ...member, id: "promoted" }),
    ).resolves.toBeUndefined();
  });
});
