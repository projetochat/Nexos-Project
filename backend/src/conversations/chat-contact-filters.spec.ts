import "reflect-metadata";
import { expect, it, vi } from "vitest";
import {
  CHAT_FILTER_DEFAULTS,
  chatContactFiltersWhere,
  validateChatFilterConfiguration,
  saveChatFilterConfiguration,
} from "./chat-filter-configuration";
import { readChatContactFilterCatalog } from "../crm/chat-contact-filter-catalog.participant";
import { historyContactFiltersWhere } from "./contact-list-filter-predicate";
import { OperationsService } from "../operations/operations.service";
import { ConversationsController } from "./conversations.controller";
const fieldId = "11111111-1111-4111-8111-111111111111";
const profileId = "22222222-2222-4222-8222-222222222222";
const actor = {
  tenantId: "tenant-a",
  userId: "actor",
  surface: "tenant",
  permissions: ["contacts.read", "contacts.additional_fields.read"],
} as Parameters<typeof readChatContactFilterCatalog>[1];
function fixture() {
  const configuration = {
    ...CHAT_FILTER_DEFAULTS,
    contactFields: ["contactProfile", `additional:${fieldId}`],
  };
  const db = {
    messagingConnection: { count: vi.fn().mockResolvedValue(2) },
    tenantChatFilterConfiguration: {
      findUnique: vi.fn().mockResolvedValue({ revision: 1, configuration }),
    },
    contactCustomField: {
      findMany: vi
        .fn()
        .mockResolvedValue([{ id: fieldId, label: "Região", options: ["Sul", "Norte"] }]),
    },
    customerBranch: { findMany: vi.fn().mockResolvedValue([]) },
    customerDepartment: { findMany: vi.fn().mockResolvedValue([]) },
    contactProfile: { findMany: vi.fn().mockResolvedValue([{ id: profileId, name: "Gestor" }]) },
    tag: { findMany: vi.fn().mockResolvedValue([]) },
  };
  return { db, configuration };
}
it("accepts old six flags and optional bounded field identifiers, rejecting malformed additions", () => {
  expect(validateChatFilterConfiguration(CHAT_FILTER_DEFAULTS)).toEqual({
    ...CHAT_FILTER_DEFAULTS,
    printLogs: false,
    printCorporateData: false,
    cardFields: { customer: true, department: true, profile: true },
  });
  expect(
    validateChatFilterConfiguration({
      ...CHAT_FILTER_DEFAULTS,
      contactFields: [`additional:${fieldId}`],
    }),
  ).toHaveProperty("contactFields", [`additional:${fieldId}`]);
  for (const contactFields of [
    ["unknown"],
    ["tags", "tags"],
    [1],
    ["additional:foreign"],
    new Array(65).fill("tags"),
  ])
    expect(() =>
      validateChatFilterConfiguration({ ...CHAT_FILTER_DEFAULTS, contactFields }),
    ).toThrow();
});
it("uses tenant/tables/type/archive predicates and returns only authorized list metadata", async () => {
  const { db } = fixture();
  const result = await readChatContactFilterCatalog(db, actor);
  expect(result.find((row) => row.id === `additional:${fieldId}`)?.label).toBe(
    "Região (adicional)",
  );
  expect(db.contactCustomField.findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { tenantId: "tenant-a", table: "CONTACTS", type: "LIST", archivedAt: null },
    }),
  );
  db.contactCustomField.findMany.mockClear();
  db.contactProfile.findMany.mockClear();
  const limited = await readChatContactFilterCatalog(db, {
    ...actor,
    permissions: ["settings.manage"],
  });
  expect(limited.some((row) => row.id.startsWith("additional:"))).toBe(false);
  expect(limited.find((row) => row.id === "contactProfile")?.options).toEqual([]);
  expect(db.contactCustomField.findMany).not.toHaveBeenCalled();
  expect(db.contactProfile.findMany).not.toHaveBeenCalled();
});
it("constructs database predicates before pagination, including tenant on additional values and definitions", async () => {
  const { db } = fixture();
  const where = await chatContactFiltersWhere(
    db,
    actor,
    JSON.stringify({ contactProfile: profileId, [`additional:${fieldId}`]: "Sul" }),
  );
  expect(where).toEqual({
    contact: {
      AND: [
        { tenantId: "tenant-a", archivedAt: null },
        { contactProfileId: profileId },
        {
          customFieldValues: {
            some: {
              tenantId: "tenant-a",
              fieldId,
              value: "Sul",
              field: { tenantId: "tenant-a", table: "CONTACTS", type: "LIST", archivedAt: null },
            },
          },
        },
      ],
    },
  });
});
it("rejects unavailable, disabled, unauthorized and obsolete options instead of broadening the query", async () => {
  for (const mode of ["missing", "disabled", "unauthorized", "option"] as const) {
    const { db, configuration } = fixture();
    if (mode === "missing") db.contactCustomField.findMany.mockResolvedValue([]);
    if (mode === "disabled") configuration.contactFields = [];
    await expect(
      chatContactFiltersWhere(
        db,
        mode === "unauthorized" ? { ...actor, permissions: ["contacts.read"] } : actor,
        JSON.stringify({ [`additional:${fieldId}`]: mode === "option" ? "Leste" : "Sul" }),
      ),
    ).rejects.toMatchObject({ status: 400 });
  }
  const { db } = fixture();
  for (const raw of ["bad", "[]", "null", "1"])
    await expect(chatContactFiltersWhere(db, actor, raw)).rejects.toMatchObject({ status: 400 });
  expect(await chatContactFiltersWhere(db, actor, undefined)).toEqual({});
});
it("rejects a foreign/customers/archived additional field before configuration write or audit", async () => {
  const { db } = fixture();
  db.contactCustomField.findMany.mockResolvedValue([]);
  const tx = {
    ...db,
    $queryRaw: vi.fn().mockResolvedValue([{ id: "tenant-a" }]),
    $executeRaw: vi.fn(),
    tenantChatFilterConfiguration: { ...db.tenantChatFilterConfiguration, upsert: vi.fn() },
  };
  await expect(
    saveChatFilterConfiguration(
      { $transaction: async <T>(fn: (transaction: typeof tx) => Promise<T>) => fn(tx) } as never,
      actor,
      {
        expectedRevision: 1,
        configuration: { ...CHAT_FILTER_DEFAULTS, contactFields: [`additional:${fieldId}`] },
      },
    ),
  ).rejects.toMatchObject({ status: 400 });
  expect(tx.tenantChatFilterConfiguration.upsert).not.toHaveBeenCalled();
  expect(tx.$executeRaw).not.toHaveBeenCalled();
});
it("propagates the same contact filter into bulk selection before selecting matching IDs", async () => {
  const { db } = fixture();
  const controller = new ConversationsController(
    db,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const build = vi
    .spyOn(
      controller as unknown as { buildWhere: ConversationsController["buildWhere"] },
      "buildWhere",
    )
    .mockResolvedValue({ AND: [] });
  const contactFilters = JSON.stringify({ contactProfile: profileId });
  await (
    controller as unknown as {
      buildBulkSelectionWhere: ConversationsController["buildBulkSelectionWhere"];
    }
  ).buildBulkSelectionWhere({ tab: "ativas", contactFilters }, actor);
  expect(build).toHaveBeenCalledWith(
    actor,
    expect.objectContaining({ contactFilters }),
    expect.anything(),
  );
});

it("applies identical contact predicates to History count and rows before pagination", async () => {
  const { db: base } = fixture();
  const db = Object.assign(base, {
    tenant: { findUnique: vi.fn().mockResolvedValue({ timezone: "America/Sao_Paulo" }) },
    conversation: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
    $transaction: vi.fn(async (queries: Promise<unknown>[]) => Promise.all(queries)),
  });
  const current = {
    ...actor,
    roleKey: "agent",
    permissions: [...actor.permissions, "history.read"],
    connectionIds: ["instance-a"],
    chatDepartmentIds: ["department-a"],
  };
  await new OperationsService(db, {} as never).history(current, {
    page: 3,
    pageSize: 20,
    status: "fechada",
    contactFilters: JSON.stringify({ contactProfile: profileId }),
  });
  const rows = db.conversation.findMany.mock.calls.at(-1)[0];
  const count = db.conversation.count.mock.calls.at(-1)[0];
  expect(rows).toMatchObject({ skip: 40, take: 20 });
  expect(count.where).toEqual(rows.where);
  expect(rows.where.AND).toContainEqual({
    contact: { AND: [{ tenantId: "tenant-a", archivedAt: null }, { contactProfileId: profileId }] },
  });
  expect(JSON.stringify(rows.where)).toContain("instance-a");
  expect(JSON.stringify(rows.where)).toContain("department-a");
  expect(db.tenantChatFilterConfiguration.findUnique).not.toHaveBeenCalled();
});

it("History validates grants and active catalog without requiring SQL access to Chat visual settings", async () => {
  const { db } = fixture();
  const readSettings = db.tenantChatFilterConfiguration.findUnique;
  Object.defineProperty(db, "tenantChatFilterConfiguration", {
    get: () => {
      throw Error("CHAT_TABLE_MUST_NOT_BE_READ_BY_TASKS");
    },
  });
  await expect(
    historyContactFiltersWhere(
      db,
      { ...actor, permissions: [...actor.permissions, "history.read"] },
      JSON.stringify({ contactProfile: profileId }),
    ),
  ).resolves.toHaveProperty("contact");
  expect(readSettings).not.toHaveBeenCalled();
  db.contactProfile.findMany.mockClear();
  await expect(
    historyContactFiltersWhere(db, actor, JSON.stringify({ contactProfile: profileId })),
  ).rejects.toMatchObject({ status: 403 });
  expect(db.contactProfile.findMany).not.toHaveBeenCalled();
});
