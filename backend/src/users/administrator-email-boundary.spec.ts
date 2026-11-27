import { afterEach, describe, expect, it, vi } from "vitest";
import { UsersController } from "./users.controller";
const root = "6550ba7d-0000-4000-8000-000000000001",
  client = "6550ba7d-0000-4000-8000-000000000002";
const member = { role: { key: "tenant_admin" }, user: { email: "admin@example.invalid" } };
afterEach(() => vi.unstubAllEnvs());
describe("administrator email boundary", () => {
  const controller = Object.create(UsersController.prototype) as {
    assertAdministratorEmailChange: UsersController["assertAdministratorEmailChange"];
  };
  const db = {
    platformSetting: {
      findMany: vi
        .fn()
        .mockResolvedValue([{ key: "root_tenant_registry", value: { tenantId: root } }]),
    },
  };
  it("denies a changed administrator email from a client tenant", async () => {
    vi.stubEnv("TRIXUS_ROOT_TENANT_ID", "");
    await expect(
      controller.assertAdministratorEmailChange(
        db,
        member,
        { email: "new@example.invalid" },
        { tenantId: client },
      ),
    ).rejects.toMatchObject({ status: 403 });
  });
  it("admits root administrator changes without changing other authorization checks", async () => {
    vi.stubEnv("TRIXUS_ROOT_TENANT_ID", "");
    await expect(
      controller.assertAdministratorEmailChange(
        db,
        member,
        { email: "new@example.invalid" },
        { tenantId: root },
      ),
    ).resolves.toBeUndefined();
  });
  it("does not treat equivalent email casing as a change", async () => {
    await expect(
      controller.assertAdministratorEmailChange(
        {},
        member,
        { email: " ADMIN@example.invalid " },
        { tenantId: client },
      ),
    ).resolves.toBeUndefined();
  });
  it("does not impose the administrator-only restriction on ordinary attendants", async () => {
    await expect(
      controller.assertAdministratorEmailChange(
        {},
        { ...member, role: { key: "attendant" } },
        { email: "new@example.invalid" },
        { tenantId: client },
      ),
    ).resolves.toBeUndefined();
  });
});
