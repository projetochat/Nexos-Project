import "reflect-metadata";
import { GUARDS_METADATA, PATH_METADATA, METHOD_METADATA } from "@nestjs/common/constants";
import { describe, expect, it, vi } from "vitest";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../auth/permissions.guard";
import { PERMISSIONS_KEY } from "../auth/permissions.decorator";
import { CrmController } from "./crm.controller";
import { ContactReadController } from "./contact-read.controller";
import { ContactReadService, contactInclude } from "./contact-read.service";

describe("Directory passive contact reads", () => {
  it("preserves auth, read permissions and legacy URLs on the independent controller", () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, ContactReadController)).toEqual([
      JwtAuthGuard,
      PermissionsGuard,
    ]);
    expect(Reflect.getMetadata(PATH_METADATA, ContactReadController)).toEqual(
      Reflect.getMetadata(PATH_METADATA, CrmController),
    );
    for (const method of ["contactOptions", "findContact"] as const) {
      for (const key of [PATH_METADATA, METHOD_METADATA, PERMISSIONS_KEY]) {
        expect(Reflect.getMetadata(key, ContactReadController.prototype[method])).toEqual(
          Reflect.getMetadata(key, CrmController.prototype[method]),
        );
      }
      expect(Reflect.getMetadata(PERMISSIONS_KEY, ContactReadController.prototype[method])).toEqual(
        ["contacts.read"],
      );
    }
  });

  it("does not reveal a missing, archived or foreign contact", async () => {
    const findFirst = vi.fn().mockResolvedValue(null);
    const service = new ContactReadService({ contact: { findFirst } } as never);
    await expect(
      service.findContact("foreign", { tenantId: "tenant-a" } as never),
    ).rejects.toMatchObject({ status: 404 });
    expect(findFirst).toHaveBeenCalledExactlyOnceWith({
      where: { id: "foreign", tenantId: "tenant-a", archivedAt: null },
      include: contactInclude,
    });
  });

  it("reads option sets in one transaction, scoped to the current tenant with legacy projections", async () => {
    const connection = {
      id: "i",
      name: "Instance",
      color: "#123",
      externalReference: "ref",
      ownerPhoneNormalized: "synthetic",
      status: "CONNECTED",
    };
    const dept = {
      id: "d",
      tenantId: "tenant-a",
      name: "Dept",
      customerId: "c",
      customer: { id: "c", name: "Customer" },
      active: true,
      _count: { contacts: 2 },
    };
    const calls = {
      messagingConnection: { findMany: vi.fn().mockResolvedValue([connection]) },
      customerDepartment: { findMany: vi.fn().mockResolvedValue([dept]) },
      contactProfile: { findMany: vi.fn().mockResolvedValue([]) },
      tag: { findMany: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn((queries: Promise<unknown>[]) => Promise.all(queries)),
    };
    const result = await new ContactReadService(calls as never).contactOptions({
      tenantId: "tenant-a",
    } as never);
    for (const table of [
      calls.messagingConnection,
      calls.customerDepartment,
      calls.contactProfile,
      calls.tag,
    ]) {
      expect(table.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ tenantId: "tenant-a", archivedAt: null }),
        }),
      );
    }
    expect(calls.$transaction).toHaveBeenCalledOnce();
    expect(result.instances).toEqual([
      {
        id: "i",
        value: "i",
        name: "Instance",
        color: "#123",
        externalReference: "ref",
        ownerPhone: "synthetic",
        status: "CONNECTED",
      },
    ]);
    expect(result.departments[0]).toMatchObject({
      nome: "Dept",
      descricao: "Customer",
      contactCount: 2,
      customerId: "c",
    });
  });

  it("keeps legacy lookup and serialization on the same implementation", async () => {
    const contact = {
      id: "c",
      tenantId: "tenant-a",
      name: "Contact",
      instanceIds: [],
      instance: "legacy",
      tags: [],
      customFieldValues: [],
      companyRole: null,
    };
    const prisma = { contact: { findFirst: vi.fn().mockResolvedValue(contact) } };
    const current = {
      tenantId: "tenant-a",
      roleKey: "agent",
      permissions: ["contacts.read"],
    } as never;
    const legacy = new CrmController(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const independent = new ContactReadController(new ContactReadService(prisma as never));
    expect(await independent.findContact("c", current)).toEqual(
      await legacy.findContact("c", current),
    );
    expect(await independent.findContact("c", current)).toMatchObject({
      nome: "Contact",
      instanceIds: ["legacy"],
    });
  });
});
