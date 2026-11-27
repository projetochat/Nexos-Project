import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import { ConfigService } from "@nestjs/config";
import { RootCustomerLinkService } from "./root-customer-link.service";
import { RootCustomerLinkController } from "./root-customer-link.controller";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PlatformAuthGuard } from "./platform-auth.guard";
const root = "22222222-2222-4222-8222-222222222222",
  clientId = "33333333-3333-4333-8333-333333333333",
  customerId = "44444444-4444-4444-8444-444444444444";
const actor = { userId: "actor", platformRole: "ADMIN" } as never;
const payload = { customerId, confirmCustomerId: customerId, confirmPlatformClientId: clientId };
function fixture() {
  const db = {
    tenantMembership: {
      findFirst: vi.fn().mockResolvedValue({
        role: {
          key: "agent",
          active: true,
          permissions: [{ permissionId: "contacts.read" }, { permissionId: "contacts.update" }],
        },
      }),
    },
    customerCommercialProfile: {
      findFirst: vi.fn().mockResolvedValue({
        id: clientId,
        customerId,
        customer: { id: customerId, name: "Canonical customer" },
      }),
    },
    $transaction: vi.fn(),
  };
  return {
    db,
    service: new RootCustomerLinkService(
      db as never,
      new ConfigService({ TRIXUS_ROOT_TENANT_ID: root }),
    ),
  };
}
describe("Retired parallel customer linking", () => {
  it("retains authentication guards", () =>
    expect(Reflect.getMetadata(GUARDS_METADATA, RootCustomerLinkController)).toEqual([
      JwtAuthGuard,
      PlatformAuthGuard,
    ]));
  it("reads only the canonical customer under the registered root", async () => {
    const f = fixture();
    await expect(f.service.read(clientId, actor)).resolves.toMatchObject({
      platformClientId: clientId,
      tenantId: root,
      customerId,
      customer: { id: customerId, name: "Canonical customer" },
    });
    expect(f.db.customerCommercialProfile.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: clientId, customerTenantId: root } }),
    );
  });
  it("requires the actor's own active root membership", async () => {
    const f = fixture();
    f.db.tenantMembership.findFirst.mockResolvedValue(null as never);
    await expect(f.service.read(clientId, actor)).rejects.toThrow("Vínculo operacional ativo");
    expect(f.db.customerCommercialProfile.findFirst).not.toHaveBeenCalled();
  });
  it("a global administrator does not replace a root customer grant", async () => {
    const f = fixture();
    f.db.tenantMembership.findFirst.mockResolvedValue({
      role: { key: "agent", active: true, permissions: [] },
    });
    await expect(f.service.read(clientId, actor)).rejects.toThrow("perfil operacional");
    expect(f.db.customerCommercialProfile.findFirst).not.toHaveBeenCalled();
  });
  it.each(["link", "unlink"] as const)(
    "%s cannot create, replace or detach a canonical identity",
    async (operation) => {
      const f = fixture();
      await expect(f.service[operation](clientId, payload, actor)).rejects.toMatchObject({
        status: 410,
      });
      expect(f.db.$transaction).not.toHaveBeenCalled();
      expect(f.db.customerCommercialProfile.findFirst).not.toHaveBeenCalled();
    },
  );
  it.each(["link", "unlink"] as const)(
    "%s validates grants before returning retirement",
    async (operation) => {
      const f = fixture();
      f.db.tenantMembership.findFirst.mockResolvedValue({
        role: { key: "agent", active: true, permissions: [{ permissionId: "contacts.read" }] },
      });
      await expect(f.service[operation](clientId, payload, actor)).rejects.toMatchObject({
        status: 403,
      });
    },
  );
  it("reports an unavailable commercial profile without leaking a foreign customer", async () => {
    const f = fixture();
    f.db.customerCommercialProfile.findFirst.mockResolvedValue(null as never);
    await expect(f.service.read(clientId, actor)).rejects.toMatchObject({ status: 404 });
  });
});
