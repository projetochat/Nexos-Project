import { describe, expect, it, vi } from "vitest";
import { ConfigService } from "@nestjs/config";
import { resolveRootTenantRegistry } from "./root-tenant-registry";
const root = "22222222-2222-4222-8222-222222222222";
describe("Protected root tenant resolver", () => {
  it("prefers an explicit UUID environment binding without reading the database", async () => {
    const prisma = { platformSetting: { findUnique: vi.fn() } };
    await expect(
      resolveRootTenantRegistry(new ConfigService({ TRIXUS_ROOT_TENANT_ID: root }), prisma),
    ).resolves.toEqual({ tenantId: root, source: "environment" });
    expect(prisma.platformSetting.findUnique).not.toHaveBeenCalled();
  });
  it("rejects an invalid configured environment value instead of silently falling back", async () => {
    const prisma = { platformSetting: { findUnique: vi.fn() } };
    await expect(
      resolveRootTenantRegistry(
        new ConfigService({ TRIXUS_ROOT_TENANT_ID: "name-is-not-id" }),
        prisma,
      ),
    ).rejects.toMatchObject({ response: { code: "ROOT_TENANT_CONFIGURATION_INVALID" } });
    expect(prisma.platformSetting.findUnique).not.toHaveBeenCalled();
  });
  it("reads only the explicitly saved UUID registry when no environment binding exists", async () => {
    const findUnique = vi.fn().mockResolvedValue({ value: { tenantId: root } });
    await expect(
      resolveRootTenantRegistry(new ConfigService({}), { platformSetting: { findUnique } }),
    ).resolves.toEqual({ tenantId: root, source: "registry" });
    expect(findUnique).toHaveBeenCalledWith({
      where: { key: "root_tenant_registry" },
      select: { value: true },
    });
  });
  it("does not infer a root by name or create a default", async () => {
    await expect(
      resolveRootTenantRegistry(new ConfigService({}), {
        platformSetting: { findUnique: vi.fn().mockResolvedValue(null) },
      }),
    ).resolves.toEqual({ tenantId: null, source: "unconfigured" });
  });
  it.each([null, {}, { tenantId: "trixus" }])(
    "fails closed on malformed stored registry %s",
    async (value) => {
      await expect(
        resolveRootTenantRegistry(new ConfigService({}), {
          platformSetting: { findUnique: vi.fn().mockResolvedValue({ value }) },
        }),
      ).rejects.toMatchObject({ response: { code: "ROOT_TENANT_CONFIGURATION_INVALID" } });
    },
  );
});
