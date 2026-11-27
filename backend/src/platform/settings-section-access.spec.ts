import "reflect-metadata";
import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("../auth/central-authority", () => ({ assertCentralAuthority: vi.fn() }));
import { assertCentralAuthority } from "../auth/central-authority";
import { PlatformAuthGuard } from "./platform-auth.guard";
import { PLATFORM_PERMISSIONS_KEY, PLATFORM_SETTINGS_READ_KEY } from "./platform-auth.decorator";
import { PlatformAdministrationController } from "./platform-administration.controller";
function fixture(permissions: string[], marked: boolean, impersonation = false) {
  vi.mocked(assertCentralAuthority).mockResolvedValue({
    membership: { roleId: "r", role: { key: "operator" } },
    centralPermissions: permissions,
  } as never);
  const reflector = {
    getAllAndOverride: vi.fn((key: string) =>
      key === PLATFORM_PERMISSIONS_KEY
        ? ["platform.audit.read"]
        : key === PLATFORM_SETTINGS_READ_KEY
          ? marked
          : undefined,
    ),
  };
  const prisma = {
    impersonationSession: {
      findFirst: vi.fn().mockResolvedValue(impersonation ? { id: "i" } : null),
    },
  };
  const request = { user: { userId: "u" } };
  const context = {
    getHandler: () => () => {},
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => request }),
  };
  return { guard: new PlatformAuthGuard(reflector as never, prisma as never), context, prisma };
}
describe("explicit settings section read admission", () => {
  beforeEach(() => vi.clearAllMocks());
  it("admits settings editors only on marked shared read endpoints", async () => {
    const f = fixture(["platform.settings.update"], true);
    await expect(f.guard.canActivate(f.context as never)).resolves.toBe(true);
  });
  it("does not make configuration access a global administrative bypass", async () => {
    const f = fixture(["platform.settings.update"], false);
    await expect(f.guard.canActivate(f.context as never)).rejects.toMatchObject({ status: 403 });
  });
  it("preserves legacy audit read without granting configuration editing", async () => {
    const f = fixture(["platform.audit.read"], true);
    await expect(f.guard.canActivate(f.context as never)).resolves.toBe(true);
    expect(f.prisma.impersonationSession.findFirst).not.toHaveBeenCalled();
  });
  it("blocks use of the editor fallback during impersonation", async () => {
    const f = fixture(["platform.settings.update"], true, true);
    await expect(f.guard.canActivate(f.context as never)).rejects.toMatchObject({ status: 403 });
  });
  it("projects licensing without responsible contact, email or tenant administrative fields", async () => {
    const controller = Object.create(
      PlatformAdministrationController.prototype,
    ) as PlatformAdministrationController & { platform: { listTenants: ReturnType<typeof vi.fn> } };
    controller.platform = {
      listTenants: vi.fn().mockResolvedValue({
        items: [
          {
            id: "t",
            name: "Tenant",
            slug: "tenant",
            status: "ACTIVE",
            plan: { name: "Plan", privateField: "secret" },
            subscriptionStatus: "ACTIVE",
            connections: 1,
            responsibleEmail: "private@example.invalid",
            responsibleName: "Private",
            configuration: {},
          },
        ],
        total: 1,
        page: 1,
        pageSize: 25,
      }),
    };
    const result = await controller.settingsLicenses({});
    expect(result.items[0]).toEqual({
      id: "t",
      name: "Tenant",
      slug: "tenant",
      status: "ACTIVE",
      plan: { name: "Plan" },
      subscriptionStatus: "ACTIVE",
      connections: 1,
    });
  });
});
