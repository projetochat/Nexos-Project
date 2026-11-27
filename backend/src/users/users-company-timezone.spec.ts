import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { RequestMethod } from "@nestjs/common";
import { UsersController } from "./users.controller";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../auth/permissions.guard";
import type { AuthenticatedUser } from "../auth/auth.types";
const current = {
  userId: "actor",
  tenantId: "tenant-a",
  membershipId: "member-a",
  surface: "tenant",
} as AuthenticatedUser;
function setup() {
  const prisma = {
    tenant: {
      findUniqueOrThrow: vi.fn().mockResolvedValue({ timezone: "America/Sao_Paulo" }),
      update: vi.fn(),
    },
    tenantMembership: { findFirst: vi.fn() },
    user: { findFirst: vi.fn() },
    platformSetting: { findMany: vi.fn() },
  };
  return { prisma, controller: new UsersController(prisma as never, {} as never) };
}
describe("read-only company timezone preflight", () => {
  it("uses GET company/timezone and the same session/membership/settings grant as company writes", () => {
    const handler = UsersController.prototype.companyTimezone;
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe("company/timezone");
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.GET);
    expect(Reflect.getMetadata(GUARDS_METADATA, UsersController)).toContain(JwtAuthGuard);
    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toContain(PermissionsGuard);
    expect(Reflect.getMetadata("permissions", handler)).toEqual(
      Reflect.getMetadata("permissions", UsersController.prototype.updateCompany),
    );
    expect(Reflect.getMetadata("permissions", handler)).toEqual(["settings.manage"]);
  });
  it("reads only timezone scoped to the current tenant and performs no materialization", async () => {
    const x = setup();
    await expect(x.controller.companyTimezone(current)).resolves.toEqual({
      timezone: "America/Sao_Paulo",
    });
    expect(x.prisma.tenant.findUniqueOrThrow).toHaveBeenCalledWith({
      where: { id: "tenant-a" },
      select: { timezone: true },
    });
    expect(x.prisma.tenant.update).not.toHaveBeenCalled();
    expect(x.prisma.tenantMembership.findFirst).not.toHaveBeenCalled();
    expect(x.prisma.user.findFirst).not.toHaveBeenCalled();
    expect(x.prisma.platformSetting.findMany).not.toHaveBeenCalled();
  });
  it("rejects impersonation before reads so restoration preflight cannot pass", async () => {
    const x = setup();
    await expect(
      x.controller.companyTimezone({ ...current, impersonationSessionId: "impersonation" }),
    ).rejects.toMatchObject({ status: 403 });
    expect(x.prisma.tenant.findUniqueOrThrow).not.toHaveBeenCalled();
    expect(x.prisma.tenant.update).not.toHaveBeenCalled();
  });
  it("does not fall back to another tenant or a made-up value when the scoped tenant is unavailable", async () => {
    const x = setup();
    x.prisma.tenant.findUniqueOrThrow.mockRejectedValue(Error("TENANT_NOT_FOUND"));
    await expect(x.controller.companyTimezone(current)).rejects.toThrow("TENANT_NOT_FOUND");
    expect(x.prisma.tenant.findUniqueOrThrow).toHaveBeenCalledTimes(1);
    expect(x.prisma.tenant.update).not.toHaveBeenCalled();
  });
});
