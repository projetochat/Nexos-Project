import { beforeEach, describe, expect, it, vi } from "vitest";
import { UsersController } from "./users.controller";
import { assertOriginalAdministratorActor } from "../auth/original-tenant-administrator";
vi.mock("../auth/original-tenant-administrator", async (load) => ({
  ...(await load<typeof import("../auth/original-tenant-administrator")>()),
  assertOriginalAdministratorActor: vi.fn(),
}));
const actor = { tenantId: "tenant", membershipId: "original", userId: "user" } as never;
const member = { id: "original", userId: "user", role: { id: "admin-role", key: "tenant_admin" } };
describe("original administrator self editing", () => {
  const controller = new UsersController({} as never, {} as never) as {
    assertMembershipEditable: UsersController["assertMembershipEditable"];
    assertSelfAccessPreserved: UsersController["assertSelfAccessPreserved"];
    assertMasterMembershipProtected: UsersController["assertMasterMembershipProtected"];
  };
  beforeEach(() => vi.mocked(assertOriginalAdministratorActor).mockReset());
  it("requires original authority for own administrator record", async () => {
    await controller.assertMembershipEditable({}, member, actor);
    expect(assertOriginalAdministratorActor).toHaveBeenCalledWith({}, actor);
  });
  it("rejects another administrator record", async () => {
    await expect(
      controller.assertMembershipEditable({}, { ...member, id: "another" }, actor),
    ).rejects.toThrow("master");
    expect(assertOriginalAdministratorActor).not.toHaveBeenCalled();
  });
  it("rejects own record without original authority", async () => {
    vi.mocked(assertOriginalAdministratorActor).mockRejectedValueOnce(new Error("Not original"));
    await expect(controller.assertMembershipEditable({}, member, actor)).rejects.toThrow(
      "Not original",
    );
  });
  it.each([{ roleId: "agent-role" }, { status: "DISABLED" }, { membershipStatus: "SUSPENDED" }])(
    "preserves own role and active access: %j",
    (dto) => {
      expect(() => controller.assertSelfAccessPreserved(member, dto, actor)).toThrow();
    },
  );
  it("preserves administrator deletion/reactivation protection", () => {
    expect(() => controller.assertMasterMembershipProtected(member)).toThrow("master");
  });
});
