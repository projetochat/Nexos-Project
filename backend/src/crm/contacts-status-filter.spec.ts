import "reflect-metadata";
import { it, expect, vi } from "vitest";
import { ContactManagementService } from "./contact-management.service";
const current = {
  tenantId: "tenant-a",
  userId: "user-a",
  surface: "tenant",
  permissions: ["contacts.read", "contacts.update"],
} as never;
function setup() {
  const contact = {
    findMany: vi.fn().mockResolvedValue([]),
    count: vi.fn().mockResolvedValue(4),
    updateMany: vi.fn().mockResolvedValue({ count: 4 }),
  };
  const prisma = {
    contact,
    $transaction: vi.fn(
      async (
        p: Promise<unknown>[] | ((transaction: { contact: typeof contact }) => Promise<unknown>),
      ) => (Array.isArray(p) ? Promise.all(p) : p({ contact })),
    ),
  };
  const profilePictures = { enqueueMissing: vi.fn(), enqueuePlaceholderNames: vi.fn() };
  const service = Object.assign(
    Object.create(ContactManagementService.prototype) as ContactManagementService,
    { prisma, profilePictures },
  );
  return { service, contact };
}
it.each([
  ["active", true],
  ["inactive", false],
] as const)(
  "applies %s to the complete listing and total before pagination",
  async (status, active) => {
    const { service, contact } = setup();
    await service.listContacts({ status, page: 2, pageSize: 2 }, current);
    expect(contact.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenantId: "tenant-a", archivedAt: null, active }),
        skip: 2,
        take: 2,
      }),
    );
    expect(contact.count).toHaveBeenCalledWith({
      where: expect.objectContaining({ tenantId: "tenant-a", active }),
    });
  },
);
it("keeps All unconstrained by active while excluding archived contacts and groups", async () => {
  const { service } = setup();
  const where = await service.configuredContactListWhere({ status: "all" }, current);
  expect(where).toMatchObject({
    tenantId: "tenant-a",
    archivedAt: null,
    NOT: { normalizedPhone: { startsWith: "group:" } },
  });
  expect(where).not.toHaveProperty("active");
});
it("applies the identical status predicate to all-filtered bulk selection", async () => {
  const { service, contact } = setup();
  await service.bulkUpdateContacts(
    { allFiltered: true, filters: { status: "inactive" }, delete: true },
    current,
  );
  expect(contact.count).toHaveBeenCalledWith({
    where: expect.objectContaining({ tenantId: "tenant-a", active: false }),
  });
  expect(contact.updateMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({ tenantId: "tenant-a", active: false, archivedAt: null }),
    }),
  );
});
it.each(["wrong", true, {}])(
  "rejects an invalid bulk status without a query (%j)",
  async (status) => {
    const { service, contact } = setup();
    await expect(
      service.bulkUpdateContacts({ allFiltered: true, filters: { status }, delete: true }, current),
    ).rejects.toMatchObject({ status: 400 });
    expect(contact.count).not.toHaveBeenCalled();
    expect(contact.updateMany).not.toHaveBeenCalled();
  },
);
