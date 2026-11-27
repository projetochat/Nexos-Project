import "reflect-metadata";
import { hash } from "bcryptjs";
import { describe, expect, it } from "vitest";
import { UsersController } from "./users.controller";
const actor = {
  userId: "original-user",
  membershipId: "original-member",
  tenantId: "tenant",
} as never;
async function fixture() {
  return {
    id: "original-member",
    userId: "original-user",
    role: { key: "tenant_admin" },
    user: {
      email: "admin@example.test",
      avatarUrl: null,
      passwordHash: await hash("current-password", 4),
    },
  };
}
const controller = new UsersController({} as never, {} as never) as {
  assertOriginalSelfCredentialChange: UsersController["assertOriginalSelfCredentialChange"];
};
describe("administrator credentials consolidated into attendant editing", () => {
  it("retires duplicate company credentials", () =>
    expect(UsersController.prototype).not.toHaveProperty("updateAdministratorCredentials"));
  it("allows tenant name only without current password", async () =>
    expect(
      await controller.assertOriginalSelfCredentialChange(
        await fixture(),
        { name: "New name" },
        actor,
      ),
    ).toBe(false));
  it("ignores unchanged global fields", async () =>
    expect(
      await controller.assertOriginalSelfCredentialChange(
        await fixture(),
        { email: "admin@example.test", avatarUrl: null },
        actor,
      ),
    ).toBe(false));
  it.each([
    { password: "new-password" },
    { email: "new@example.test" },
    { avatarUrl: "data:image/png;base64,dGVzdA==" },
  ])("allows authorized own changes without current password: %j", async (dto) => {
    await expect(
      controller.assertOriginalSelfCredentialChange(await fixture(), dto, actor),
    ).resolves.toBe(true);
  });
  it("does not require or validate the retired current-password input", async () => {
    await expect(
      controller.assertOriginalSelfCredentialChange(
        await fixture(),
        { password: "new-password", currentPassword: "obsolete-input" },
        actor,
      ),
    ).resolves.toBe(true);
  });
  it("does not exempt another administrator", async () => {
    await expect(
      controller.assertOriginalSelfCredentialChange(
        { ...(await fixture()), id: "other-member" },
        { password: "new-password", currentPassword: "current-password" },
        actor,
      ),
    ).resolves.toBe(false);
  });
  it("rejects reusing password", async () => {
    await expect(
      controller.assertOriginalSelfCredentialChange(
        await fixture(),
        { password: "current-password", currentPassword: "current-password" },
        actor,
      ),
    ).rejects.toThrow("diferente");
  });
  it("checks password reuse against the latest stored password", async () => {
    const latest = {
      ...(await fixture()),
      user: { ...(await fixture()).user, passwordHash: await hash("new-password", 4) },
    };
    await expect(
      controller.assertOriginalSelfCredentialChange(latest, { password: "new-password" }, actor),
    ).rejects.toThrow("diferente");
  });
});
