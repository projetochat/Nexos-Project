import "reflect-metadata";
import { it, expect, vi } from "vitest";
import { ContactManagementService } from "./contact-management.service";
import { ConversationsController } from "../conversations/conversations.controller";
const current = {
  tenantId: "tenant-a",
  userId: "user-a",
  surface: "tenant",
  permissions: ["contacts.read"],
} as never;
function fixture() {
  const db = {
    customerBranch: { findMany: vi.fn().mockResolvedValue([]) },
    customerDepartment: { findMany: vi.fn().mockResolvedValue([]) },
    contactProfile: { findMany: vi.fn().mockResolvedValue([{ id: "profile-a", name: "Gestor" }]) },
    tag: { findMany: vi.fn().mockResolvedValue([]) },
  };
  const service = Object.create(ContactManagementService.prototype) as Omit<
    ContactManagementService,
    "prisma" | "buildContactListWhere"
  > & { prisma: typeof db; buildContactListWhere: ReturnType<typeof vi.fn> };
  service.prisma = db;
  service.buildContactListWhere = vi.fn().mockResolvedValue({
    tenantId: "tenant-a",
    archivedAt: null,
    AND: [{ instance: "instance-a" }],
  });
  return { service, db };
}
it("combines selected fields with the tenant and existing filters rather than replacing them", async () => {
  const { service } = fixture();
  const result = await service.configuredContactListWhere(
    { contactFilters: JSON.stringify({ contactProfile: "profile-a" }) },
    current,
  );
  expect(result).toEqual({
    AND: [
      { tenantId: "tenant-a", archivedAt: null, AND: [{ instance: "instance-a" }] },
      { AND: [{ tenantId: "tenant-a", archivedAt: null }, { contactProfileId: "profile-a" }] },
    ],
  });
});
it("rejects unauthorized options and malformed filters before a contact query", async () => {
  const { service } = fixture();
  await expect(
    service.configuredContactListWhere(
      { contactFilters: JSON.stringify({ contactProfile: "foreign-profile" }) },
      current,
    ),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    service.configuredContactListWhere({ contactFilters: "not-json" }, current),
  ).rejects.toMatchObject({ status: 400 });
});
it("reads shared Contacts preferences without asserting a Chat license or writing", async () => {
  const findUnique = vi.fn().mockResolvedValue(null),
    assertFeature = vi.fn().mockRejectedValue(Error("CHAT_DISABLED"));
  const controller = new ConversationsController(
    {
      messagingConnection: { count: vi.fn().mockResolvedValue(2) },
      tenantChatFilterConfiguration: { findUnique },
    } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { assertFeature } as never,
  );
  expect(await controller.contactsFilterConfiguration(current)).toMatchObject({
    revision: 0,
    configuration: { customers: false },
  });
  expect(assertFeature).not.toHaveBeenCalled();
  expect(findUnique).toHaveBeenCalledWith({
    where: { tenantId: "tenant-a" },
    select: { revision: true, configuration: true },
  });
});
