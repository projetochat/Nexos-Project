import "reflect-metadata";
import { describe, it, expect, vi } from "vitest";
import { Prisma } from "../generated/prisma";
import {
  CHAT_FILTER_DEFAULTS,
  readChatFilterConfiguration,
  saveChatFilterConfiguration,
  validateChatFilterConfiguration,
} from "./chat-filter-configuration";
import { ConversationsController } from "./conversations.controller";
import { ANY_PERMISSIONS_KEY, PERMISSIONS_KEY } from "../auth/permissions.decorator";
import { PATH_METADATA, GUARDS_METADATA } from "@nestjs/common/constants";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../auth/permissions.guard";
const actor = {
  tenantId: "tenant-a",
  userId: "actor",
  platformRole: "USER",
  surface: "tenant",
} as Parameters<typeof readChatFilterConfiguration>[1];
function setup() {
  let row: { revision: number; configuration: unknown } | null = null;
  const table = {
    findUnique: vi.fn(async () => row),
    upsert: vi.fn(
      async ({
        create,
        update,
      }: {
        create: { revision: number; configuration: unknown };
        update: { revision: number; configuration: unknown };
      }) => {
        const data = row ? update : create;
        row = {
          revision: data.revision,
          configuration: data.configuration === Prisma.DbNull ? null : data.configuration,
        };
        return row;
      },
    ),
  };
  const tx = {
    messagingConnection: { count: vi.fn().mockResolvedValue(2) },
    tenantChatFilterConfiguration: table,
    $queryRaw: vi.fn().mockResolvedValue([{ id: "tenant-a" }]),
    $executeRaw: vi.fn().mockResolvedValue(1),
  };
  const db = {
    ...tx,
    $transaction: vi.fn(async <T>(callback: (transaction: typeof tx) => Promise<T>) => {
      const before = row;
      try {
        return await callback(tx);
      } catch (error) {
        row = before;
        throw error;
      }
    }),
  };
  return { db, tx, row: () => row };
}
describe("tenant-shared visual Chat filters", () => {
  it("returns revision0 defaults without writing when absent", async () => {
    const x = setup();
    expect(await readChatFilterConfiguration(x.db as never, actor)).toEqual({
      revision: 0,
      configuration: {
        ...CHAT_FILTER_DEFAULTS,
        contactFields: [],
        printLogs: false,
        printCorporateData: false,
        cardFields: { customer: false, department: false, profile: false },
      },
      defaults: {
        ...CHAT_FILTER_DEFAULTS,
        contactFields: [],
        printLogs: false,
        printCorporateData: false,
        cardFields: { customer: false, department: false, profile: false },
      },
      instanceFilterPolicy: { required: false, locked: false },
    });
    expect(x.db.$transaction).not.toHaveBeenCalled();
    expect(x.tx.tenantChatFilterConfiguration.upsert).not.toHaveBeenCalled();
  });
  it("persists strict six flags with optimistic revision and tenant-scoped lock/audit", async () => {
    const x = setup(),
      configuration = { ...CHAT_FILTER_DEFAULTS, search: false, private: false };
    expect(
      await saveChatFilterConfiguration(x.db as never, actor, {
        expectedRevision: 0,
        configuration,
      }),
    ).toMatchObject({
      revision: 1,
      configuration: { ...configuration, search: true, private: true },
    });
    const lock = x.tx.$queryRaw.mock.calls[0][0] as Prisma.Sql;
    expect(lock.sql).toContain("FOR UPDATE");
    expect(lock.values).toContain("tenant-a");
    expect(x.tx.tenantChatFilterConfiguration.findUnique).toHaveBeenCalledWith({
      where: { tenantId: "tenant-a" },
      select: { revision: true, configuration: true },
    });
    const audit = x.tx.$executeRaw.mock.calls[0][0] as Prisma.Sql;
    expect(audit.sql).toContain('INSERT INTO "platform_audit_logs"');
    expect(audit.sql).not.toContain("RETURNING");
    expect(audit.values).toContain("tenant-a");
  });
  it("restores enabled logs and all corporate card fields to unchecked defaults", async () => {
    const x = setup();
    await saveChatFilterConfiguration(x.db as never, actor, {
      expectedRevision: 0,
      configuration: {
        ...CHAT_FILTER_DEFAULTS,
        groups: false,
        printLogs: true,
        printCorporateData: true,
        cardFields: { customer: true, department: true, profile: true },
      },
    });
    expect(
      await saveChatFilterConfiguration(x.db as never, actor, {
        expectedRevision: 1,
        configuration: null,
      }),
    ).toEqual({
      revision: 2,
      configuration: {
        ...CHAT_FILTER_DEFAULTS,
        contactFields: [],
        printLogs: false,
        printCorporateData: false,
        cardFields: { customer: false, department: false, profile: false },
      },
      defaults: {
        ...CHAT_FILTER_DEFAULTS,
        contactFields: [],
        printLogs: false,
        printCorporateData: false,
        cardFields: { customer: false, department: false, profile: false },
      },
      instanceFilterPolicy: { required: false, locked: false },
    });
    expect(x.row()?.configuration).toBe(null);
  });
  it("rejects stale revision before writes or audit", async () => {
    const x = setup();
    await expect(
      saveChatFilterConfiguration(x.db as never, actor, {
        expectedRevision: 1,
        configuration: CHAT_FILTER_DEFAULTS,
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(x.tx.tenantChatFilterConfiguration.upsert).not.toHaveBeenCalled();
    expect(x.tx.$executeRaw).not.toHaveBeenCalled();
  });
  it("rolls configuration back when the append-only audit fails", async () => {
    const x = setup();
    x.tx.$executeRaw.mockRejectedValue(Error("AUDIT_UNAVAILABLE"));
    await expect(
      saveChatFilterConfiguration(x.db as never, actor, {
        expectedRevision: 0,
        configuration: CHAT_FILTER_DEFAULTS,
      }),
    ).rejects.toThrow("AUDIT_UNAVAILABLE");
    expect(x.row()).toBe(null);
  });
  it("rolls configuration back if an audit rule suppresses the append", async () => {
    const x = setup();
    x.tx.$executeRaw.mockResolvedValue(0);
    await expect(
      saveChatFilterConfiguration(x.db as never, actor, {
        expectedRevision: 0,
        configuration: CHAT_FILTER_DEFAULTS,
      }),
    ).rejects.toMatchObject({ status: 503 });
    expect(x.row()).toBe(null);
  });
  it.each([
    {},
    [],
    { ...CHAT_FILTER_DEFAULTS, human: true },
    { ...CHAT_FILTER_DEFAULTS, bots: false },
    { ...CHAT_FILTER_DEFAULTS, queues: true },
    { ...CHAT_FILTER_DEFAULTS, search: "true" },
    { ...CHAT_FILTER_DEFAULTS, search: null },
    undefined,
  ])("rejects malformed visual metadata %j", (configuration) => {
    expect(() => validateChatFilterConfiguration(configuration)).toThrow();
  });
  it.each([-1, 0.5, 2147483647, NaN])(
    "rejects invalid revision %s before transaction",
    async (expectedRevision) => {
      const x = setup();
      await expect(
        saveChatFilterConfiguration(x.db as never, actor, {
          expectedRevision,
          configuration: null,
        }),
      ).rejects.toMatchObject({ status: 400 });
      expect(x.db.$transaction).not.toHaveBeenCalled();
    },
  );
  it.each([
    { portalAccessId: "portal" },
    { impersonationSessionId: "imp" },
    { surface: "platform" },
  ])("denies alternate configuration context %j", async (patch) => {
    const x = setup();
    await expect(
      readChatFilterConfiguration(x.db as never, { ...actor, ...patch }),
    ).rejects.toMatchObject({ status: 403 });
    expect(x.tx.tenantChatFilterConfiguration.findUnique).not.toHaveBeenCalled();
  });
  it("preserves legitimate D020 operational child sessions", async () => {
    const x = setup();
    await expect(
      readChatFilterConfiguration(x.db as never, {
        ...actor,
        parentSessionId: "operational-parent",
      }),
    ).resolves.toHaveProperty("revision", 0);
  });
  it("fails closed on malformed persisted metadata", async () => {
    const x = setup();
    x.tx.tenantChatFilterConfiguration.findUnique.mockResolvedValue({
      revision: 1,
      configuration: { human: true },
    } as never);
    await expect(readChatFilterConfiguration(x.db as never, actor)).rejects.toMatchObject({
      status: 503,
    });
  });
});
describe("Chat filter configuration route authority", () => {
  it("keeps static paths before :id and explicit read/write grants with active guards", () => {
    const proto = ConversationsController.prototype,
      keys = Object.getOwnPropertyNames(proto);
    expect(keys.indexOf("filterConfiguration")).toBeLessThan(keys.indexOf("detail"));
    expect(keys.indexOf("contactFilterCatalog")).toBeLessThan(keys.indexOf("detail"));
    expect(Reflect.getMetadata(ANY_PERMISSIONS_KEY, proto.contactFilterCatalog)).toEqual([
      "conversations.read",
      "history.read",
      "chat.configure",
    ]);
    expect(Reflect.getMetadata(PATH_METADATA, proto.filterConfiguration)).toBe(
      "filter-configuration",
    );
    expect(Reflect.getMetadata(ANY_PERMISSIONS_KEY, proto.filterConfiguration)).toEqual([
      "conversations.read",
      "history.read",
      "chat.configure",
    ]);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, proto.updateFilterConfiguration)).toEqual([
      "chat.configure",
    ]);
    expect(Reflect.getMetadata(GUARDS_METADATA, ConversationsController)).toEqual([
      JwtAuthGuard,
      PermissionsGuard,
    ]);
  });
  it("requires an enabled Chat module before reading its configuration", async () => {
    const x = setup(),
      entitlements = {
        assertFeature: vi
          .fn()
          .mockRejectedValue(Object.assign(Error("CHAT_DISABLED"), { status: 403 })),
      };
    const controller = new ConversationsController(
      x.db as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      entitlements as never,
    );
    await expect(controller.filterConfiguration(actor)).rejects.toMatchObject({ status: 403 });
    expect(entitlements.assertFeature).toHaveBeenCalledWith("tenant-a", "chat");
    expect(x.tx.tenantChatFilterConfiguration.findUnique).not.toHaveBeenCalled();
  });
});

it.each([0, 1, 2, 3])(
  "derives instance visibility from %s registered nonarchived tenant instances",
  async (count) => {
    const x = setup();
    x.tx.messagingConnection.count.mockResolvedValue(count);
    const result = await readChatFilterConfiguration(x.db as never, actor);
    expect(result.configuration.instances).toBe(false);
    expect(result.defaults.instances).toBe(false);
    expect(result.instanceFilterPolicy).toEqual({ required: false, locked: count === 0 });
    expect(x.tx.messagingConnection.count).toHaveBeenCalledWith({
      where: { tenantId: "tenant-a", archivedAt: null },
    });
    expect(x.tx.tenantChatFilterConfiguration.upsert).not.toHaveBeenCalled();
  },
);
it("preserves the disabled instance filter with multiple instances", async () => {
  const x = setup();
  await saveChatFilterConfiguration(x.db as never, actor, {
    expectedRevision: 0,
    configuration: { ...CHAT_FILTER_DEFAULTS, instances: false },
  });
  expect((x.row()?.configuration as { instances: boolean }).instances).toBe(false);
});

it.each([true, false])(
  "preserves the chosen instance filter with one instance (%s)",
  async (instances) => {
    const x = setup();
    x.tx.messagingConnection.count.mockResolvedValue(1);
    const saved = await saveChatFilterConfiguration(x.db as never, actor, {
      expectedRevision: 0,
      configuration: { ...CHAT_FILTER_DEFAULTS, instances },
    });
    expect(saved.configuration.instances).toBe(instances);
    expect(saved.instanceFilterPolicy).toEqual({ required: false, locked: false });
    expect((await readChatFilterConfiguration(x.db as never, actor)).configuration.instances).toBe(
      instances,
    );
  },
);

it("preserves an explicitly cleared contact filter selection", async () => {
  const x = setup();
  await saveChatFilterConfiguration(x.db as never, actor, {
    expectedRevision: 0,
    configuration: { ...CHAT_FILTER_DEFAULTS, contactFields: [] },
  });
  expect(
    (await readChatFilterConfiguration(x.db as never, actor)).configuration.contactFields,
  ).toEqual([]);
  expect((await readChatFilterConfiguration(x.db as never, actor)).defaults.contactFields).toEqual(
    [],
  );
});

describe("corporate print preference", () => {
  it("defaults off for old configuration and accepts only explicit booleans", () => {
    expect(validateChatFilterConfiguration({ ...CHAT_FILTER_DEFAULTS })?.printCorporateData).toBe(
      false,
    );
    expect(
      validateChatFilterConfiguration({ ...CHAT_FILTER_DEFAULTS, printCorporateData: true })
        ?.printCorporateData,
    ).toBe(true);
    expect(() =>
      validateChatFilterConfiguration({ ...CHAT_FILTER_DEFAULTS, printCorporateData: "true" }),
    ).toThrow();
  });
  it("persists the preference with the tenant revision and restores it off", async () => {
    const { db } = setup();
    const saved = await saveChatFilterConfiguration(db as never, actor, {
      expectedRevision: 0,
      configuration: { ...CHAT_FILTER_DEFAULTS, printCorporateData: true },
    });
    expect(saved.configuration.printCorporateData).toBe(true);
    const reset = await saveChatFilterConfiguration(db as never, actor, {
      expectedRevision: 1,
      configuration: null,
    });
    expect(reset.configuration.printCorporateData).toBe(false);
  });
});

describe("Chat presentation preferences", () => {
  it("keeps all corporate card fields visible for legacy configurations", () => {
    expect(validateChatFilterConfiguration({ ...CHAT_FILTER_DEFAULTS })?.cardFields).toEqual({
      customer: true,
      department: true,
      profile: true,
    });
  });
  it("removes only the retired branch filter and preserves corporate print settings", () => {
    const result = validateChatFilterConfiguration({
      ...CHAT_FILTER_DEFAULTS,
      printCorporateData: true,
      contactFields: ["customerBranch", "tags"],
      cardFields: { customer: false, department: true, profile: false },
    });
    expect(result?.contactFields).toEqual(["tags"]);
    expect(result?.printCorporateData).toBe(true);
    expect(result?.cardFields).toEqual({ customer: false, department: true, profile: false });
  });
  it("rejects malformed card preferences", () => {
    expect(() =>
      validateChatFilterConfiguration({
        ...CHAT_FILTER_DEFAULTS,
        cardFields: { customer: "false", department: true, profile: true },
      }),
    ).toThrow();
  });
});
