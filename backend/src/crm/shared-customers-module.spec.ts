import "reflect-metadata";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { describe, expect, it, vi } from "vitest";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../auth/permissions.guard";
import { PERMISSIONS_KEY } from "../auth/permissions.decorator";
import { moduleAwarePermissions } from "../auth/effective-permissions";
import { TENANT_FEATURE_KEY } from "../platform/tenant-feature.decorator";
import { CrmController } from "./crm.controller";

describe("shared Customers module boundary", () => {
  it("preserves authenticated permission guards and avoids a Chat or Tickets gate", () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, CrmController)).toEqual([
      JwtAuthGuard,
      PermissionsGuard,
    ]);
    expect(Reflect.getMetadata(TENANT_FEATURE_KEY, CrmController)).toBeUndefined();
    for (const [method, permission] of [
      ["listCustomers", "contacts.read"],
      ["findCustomer", "contacts.read"],
      ["createCustomer", "contacts.create"],
      ["updateCustomer", "contacts.update"],
      ["deleteCustomer", "contacts.delete"],
    ] as const) {
      expect(Reflect.getMetadata(PERMISSIONS_KEY, CrmController.prototype[method])).toEqual([
        permission,
      ]);
      expect(
        Reflect.getMetadata(TENANT_FEATURE_KEY, CrmController.prototype[method]),
      ).toBeUndefined();
    }
  });

  it("retains only granted customer permissions with all optional modules disabled", async () => {
    const prisma = { tenantSubscription: { findFirst: vi.fn().mockResolvedValue(null) } };
    const permissions = await moduleAwarePermissions(
      prisma,
      "tenant-a",
      { chat: false, campaigns: false, tickets: false },
      { key: "agent", permissions: [{ permissionId: "contacts.read" }] },
    );
    expect(permissions).toEqual(["contacts.read"]);
    await expect(
      moduleAwarePermissions(
        prisma,
        "tenant-a",
        { tickets: false },
        {
          key: "agent",
          permissions: [],
        },
      ),
    ).resolves.toEqual([]);
  });

  it("scopes customer listing and direct lookup to the authenticated tenant", async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const count = vi.fn().mockResolvedValue(0);
    const findFirst = vi.fn().mockResolvedValue(null);
    const prisma = {
      customer: { findMany, count, findFirst },
      $transaction: (queries: Promise<unknown>[]) => Promise.all(queries),
    };
    const entitlements = { assertFeature: vi.fn() };
    const controller = new CrmController(
      prisma as never,
      {} as never,
      entitlements as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const current = { tenantId: "tenant-a" } as never;
    await controller.listCustomers({}, current);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenantId: "tenant-a", archivedAt: null } }),
    );
    expect(count).toHaveBeenCalledWith({ where: { tenantId: "tenant-a", archivedAt: null } });
    await expect(controller.findCustomer("customer-other-tenant", current)).rejects.toThrow(
      "Cliente não encontrado.",
    );
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "customer-other-tenant", tenantId: "tenant-a", archivedAt: null },
      }),
    );
    expect(entitlements.assertFeature).not.toHaveBeenCalled();
  });
});
