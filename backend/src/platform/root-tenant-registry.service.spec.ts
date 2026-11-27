import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import { ConfigService } from "@nestjs/config";
import { RootTenantRegistryService } from "./root-tenant-registry.service";
import { RootTenantRegistryController } from "./root-tenant-registry.controller";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PlatformAuthGuard } from "./platform-auth.guard";
import { PLATFORM_PERMISSIONS_KEY } from "./platform-auth.decorator";
const root = "22222222-2222-4222-8222-222222222222";
const actor = {
  userId: "actor",
  platformRole: "ADMIN",
  platformPermissions: ["platform.settings.update"],
} as never;
function fixture(env?: string) {
  const tx = {
    $executeRaw: vi.fn(),
    tenant: { findUnique: vi.fn().mockResolvedValue({ id: root, status: "ACTIVE" }) },
    tenantMembership: {
      findFirst: vi.fn().mockResolvedValue({ id: "membership" }),
      findMany: vi.fn().mockResolvedValue([{ tenant: { id: root, name: "Root", slug: "root" } }]),
    },
    platformSetting: { findUnique: vi.fn().mockResolvedValue(null), upsert: vi.fn() },
    platformAuditLog: { create: vi.fn() },
  };
  const prisma = { ...tx, $transaction: vi.fn(async (cb: (t: typeof tx) => unknown) => cb(tx)) };
  return {
    tx,
    prisma,
    service: new RootTenantRegistryService(
      prisma as never,
      new ConfigService({ TRIXUS_ROOT_TENANT_ID: env }),
    ),
  };
}
describe("Protected root registry configuration", () => {
  it("uses both auth boundaries and protected settings permissions", () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, RootTenantRegistryController)).toEqual([
      JwtAuthGuard,
      PlatformAuthGuard,
    ]);
    expect(
      Reflect.getMetadata(PLATFORM_PERMISSIONS_KEY, RootTenantRegistryController.prototype.save),
    ).toEqual(["platform.settings.update"]);
  });
  it("does not allow a database override to hide the configured environment binding", async () => {
    const f = fixture(root);
    await expect(
      f.service.save({ tenantId: root, confirmRootTenantId: root }, actor),
    ).rejects.toThrow("configuração protegida");
    expect(f.prisma.$transaction).not.toHaveBeenCalled();
  });
  it("requires the exact repeated UUID confirmation before any write", async () => {
    const f = fixture();
    await expect(
      f.service.save(
        { tenantId: root, confirmRootTenantId: "33333333-3333-4333-8333-333333333333" },
        actor,
      ),
    ).rejects.toThrow("confirmação");
    expect(f.prisma.$transaction).not.toHaveBeenCalled();
  });
  it("rejects inactive tenants and absent own operational memberships without creating links", async () => {
    const f = fixture();
    f.tx.tenant.findUnique.mockResolvedValueOnce({ id: root, status: "SUSPENDED" });
    await expect(
      f.service.save({ tenantId: root, confirmRootTenantId: root }, actor),
    ).rejects.toThrow("operacional");
    f.tx.tenantMembership.findFirst.mockResolvedValueOnce(null as never);
    await expect(
      f.service.save({ tenantId: root, confirmRootTenantId: root }, actor),
    ).rejects.toThrow("vínculo operacional ativo");
    expect(f.tx.platformSetting.upsert).not.toHaveBeenCalled();
    expect(f.tx.tenantMembership).not.toHaveProperty("create");
  });
  it("records the explicit selection and its audit in the same transaction", async () => {
    const f = fixture();
    await f.service.save({ tenantId: root, confirmRootTenantId: root }, actor);
    expect(f.tx.platformSetting.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: {
          key: "root_tenant_registry",
          value: { tenantId: root },
          updatedByUserId: "actor",
        },
      }),
    );
    expect(f.tx.platformAuditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "platform.root_tenant.configured",
          tenantId: root,
        }),
      }),
    );
    expect(f.tx.tenantMembership.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenantId: root, userId: "actor", status: "ACTIVE" }),
      }),
    );
  });
  it("propagates audit failure through the transaction", async () => {
    const f = fixture();
    f.tx.platformAuditLog.create.mockRejectedValueOnce(new Error("audit failed"));
    await expect(
      f.service.save({ tenantId: root, confirmRootTenantId: root }, actor),
    ).rejects.toThrow("audit failed");
  });
  it("lists only the actor's active operational memberships as eligible options", async () => {
    const f = fixture();
    await f.service.read(actor);
    expect(f.tx.tenantMembership.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: "actor",
          status: "ACTIVE",
          role: { active: true, key: { not: "customer_portal" } },
          tenant: { status: { in: ["ACTIVE", "TRIAL"] } },
        }),
      }),
    );
  });
});
