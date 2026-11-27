import { describe, it, expect, vi } from "vitest";
import { ContactManagementService, contactListOrderBy } from "./contact-management.service";
describe("contact header ordering before pagination", () => {
  it("preserves default ordering", () =>
    expect(contactListOrderBy(undefined)).toEqual([{ name: "asc" }, { createdAt: "desc" }]));
  it("supports descending company and profile relations", () => {
    expect(contactListOrderBy("customer", "desc")[0]).toEqual({ customer: { name: "desc" } });
    expect(contactListOrderBy("profile", "desc")[0]).toEqual({ contactProfile: { name: "desc" } });
  });
  it("uses native numeric/date fields rather than serialized labels", () => {
    for (const key of ["active", "createdAt", "updatedAt", "phone", "email"] as const)
      expect(contactListOrderBy(key, "desc")[0]).toEqual({ [key]: "desc" });
  });
});

it("applies ordering and tenant scope in the query before offset/take", async () => {
  const where = { tenantId: "tenant-a", archivedAt: null };
  const findMany = vi.fn().mockResolvedValue([]);
  const service = Object.create(ContactManagementService.prototype);
  Object.assign(service, {
    configuredContactListWhere: vi.fn().mockResolvedValue(where),
    prisma: {
      contact: { findMany, count: vi.fn().mockResolvedValue(100) },
      $transaction: (operations: unknown[]) => Promise.all(operations),
    },
    profilePictures: {
      enqueuePlaceholderNames: vi.fn().mockResolvedValue(undefined),
      enqueueMissing: vi.fn().mockResolvedValue(undefined),
    },
  });
  await service.listContacts(
    { page: 2, pageSize: 25, sortBy: "email", sortDirection: "desc" },
    { tenantId: "tenant-a" },
  );
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where,
      skip: 25,
      take: 25,
      orderBy: [{ email: "desc" }, { name: "asc" }, { id: "asc" }],
    }),
  );
});
