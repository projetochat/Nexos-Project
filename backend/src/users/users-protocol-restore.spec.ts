import type { ProtocolNumberingConfig } from "../common/protocol-numbering";
import type { Prisma } from "../generated/prisma";
import "reflect-metadata";
import type { AuthenticatedUser } from "../auth/auth.types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { ProtocolFormat, ProtocolModule, ProtocolReset } from "../generated/prisma";
import { UsersController, RestoreProtocolDefaultsDto } from "./users.controller";
import { readProtocolDefaultsRestoreState } from "./protocol-defaults-restore";
import { MAX_PROTOCOL_SEQUENCE } from "../common/protocol-floor";

const current = {
  permissions: ["chat.configure", "tickets.configure"],
  tenantId: "tenant-a",
  userId: "actor-a",
  platformRole: "USER",
} as unknown as AuthenticatedUser;
const at = new Date("2026-11-15T12:00:00.000Z");
function fixture(
  module: ProtocolModule = ProtocolModule.CHAT,
  format: ProtocolFormat = ProtocolFormat.YEAR_SEQUENCE,
) {
  let configuration: ProtocolNumberingConfig | null = {
    module,
    format,
    digits: 6,
    yearDigits: 2,
    reset: format === ProtocolFormat.YEAR_SEQUENCE ? ProtocolReset.YEARLY : ProtocolReset.NEVER,
    customPattern: null,
  };
  const rows = new Map<string, number>([
    ["2025", 900],
    ["2026", 40],
    ["GLOBAL", 12],
  ]);
  const counters = new Map<string, Map<string, number>>([
    [`tenant-a:${module}`, rows],
    [`tenant-other:${module}`, new Map([["GLOBAL", 9999]])],
  ]);
  const issued: Array<{ tenantId: string; module: ProtocolModule; protocol: string }> = [];
  const audits: Prisma.PlatformAuditLogUncheckedCreateInput[] = [];
  const counterMap = (tenantId: string, m: ProtocolModule) =>
    counters.get(`${tenantId}:${m}`) ?? new Map<string, number>();
  const tx = {
    tenantProtocolConfiguration: {
      findUnique: vi.fn(async () => configuration),
      upsert: vi.fn(
        async ({
          create,
          update,
        }: {
          create: ProtocolNumberingConfig;
          update: Partial<ProtocolNumberingConfig>;
        }) => {
          configuration = { ...configuration, ...(configuration ? update : create) };
          return configuration;
        },
      ),
    },
    protocolSequenceCounter: {
      findUnique: vi.fn(
        async ({
          where,
        }: {
          where: {
            tenantId_module_periodKey: {
              tenantId: string;
              module: ProtocolModule;
              periodKey: string;
            };
          };
        }) => {
          const k = where.tenantId_module_periodKey;
          const last = counterMap(k.tenantId, k.module).get(k.periodKey);
          return last === undefined ? null : { lastNumber: last };
        },
      ),
      aggregate: vi.fn(
        async ({ where }: { where: { tenantId: string; module: ProtocolModule } }) => ({
          _max: { lastNumber: Math.max(0, ...counterMap(where.tenantId, where.module).values()) },
        }),
      ),
      upsert: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
    platformAuditLog: {
      create: vi.fn(async ({ data }: { data: Prisma.PlatformAuditLogUncheckedCreateInput }) => {
        audits.push(data);
        return data;
      }),
    },
    conversation: { findFirst: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
    ticket: { findFirst: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
    $queryRaw: vi.fn(async (sql: Prisma.Sql) => {
      const text = sql.strings.join("?");
      const values = sql.values as Array<string | number>;
      if (text.includes("pg_advisory_xact_lock")) return [];
      if (text.includes('INSERT INTO "protocol_sequence_counters"')) {
        const [tenantId, m, floor] = values;
        const map = counterMap(String(tenantId), m as ProtocolModule);
        const old = map.get("GLOBAL") ?? 0;
        if (old >= MAX_PROTOCOL_SEQUENCE) return [];
        const next = Math.max(old, Number(floor));
        map.set("GLOBAL", next);
        counters.set(`${tenantId}:${m}`, map);
        return [{ lastNumber: next }];
      }
      if (
        text.includes('"conversation_protocol_counters"') ||
        text.includes('"ticket_protocol_counters"')
      )
        return [];
      if (text.includes('MAX("number")')) return [{ maximum: 0 }];
      const pattern = values.find((value) => typeof value === "string" && value.startsWith("^"));
      if (pattern) {
        const m = text.includes('FROM "tickets"') ? ProtocolModule.TICKET : ProtocolModule.CHAT;
        const tenantId = values.find((value) => value === "tenant-a" || value === "tenant-other");
        const regex = new RegExp(pattern);
        return [
          {
            maximum: Math.max(
              0,
              ...issued
                .filter((row) => row.tenantId === tenantId && row.module === m)
                .map((row) => {
                  const match = regex.exec(row.protocol);
                  return match ? Number(match[1]) : 0;
                }),
            ),
          },
        ];
      }
      throw new Error("Unexpected query in restore mock");
    }),
  };
  const prisma = {
    ...tx,
    $transaction: vi.fn(async <T>(cb: (transaction: typeof tx) => Promise<T>) => {
      const configBefore = configuration ? { ...configuration } : null;
      const countersBefore = new Map([...counters].map(([key, map]) => [key, new Map(map)]));
      const auditLength = audits.length;
      try {
        return await cb(tx);
      } catch (error) {
        configuration = configBefore;
        counters.clear();
        for (const [key, map] of countersBefore) counters.set(key, map);
        audits.length = auditLength;
        throw error;
      }
    }),
  };
  const entitlements = { assertFeature: vi.fn().mockResolvedValue(undefined) };
  const controller = new UsersController(
    prisma as ConstructorParameters<typeof UsersController>[0],
    entitlements as never,
  );
  return {
    tx,
    prisma,
    entitlements,
    controller,
    issued,
    audits,
    counters,
    rows: () => counterMap("tenant-a", module),
    configuration: () => configuration,
    setConfiguration: (value: ProtocolNumberingConfig | null) => {
      configuration = value;
    },
    snapshot: () =>
      readProtocolDefaultsRestoreState(
        tx as Parameters<typeof readProtocolDefaultsRestoreState>[0],
        "tenant-a",
        module,
        at,
      ),
    input: async () => {
      const state = await readProtocolDefaultsRestoreState(
        tx as Parameters<typeof readProtocolDefaultsRestoreState>[0],
        "tenant-a",
        module,
        at,
      );
      return {
        module,
        expectedPeriodKey: state.expectedPeriodKey,
        expectedSequenceState: state.expectedSequenceState,
      };
    },
  };
}
afterEach(() => vi.useRealTimers());
describe("restore protocol format without resetting numbers", () => {
  it("requires complete snapshots in DTO and the module-specific grant", async () => {
    expect(
      (await validate(plainToInstance(RestoreProtocolDefaultsDto, { module: "CHAT" }))).map(
        (error) => error.property,
      ),
    ).toEqual(expect.arrayContaining(["expectedPeriodKey", "expectedSequenceState"]));
    expect(
      Reflect.getMetadata("any-permissions", UsersController.prototype.restoreProtocolDefaults),
    ).toEqual(["chat.configure", "tickets.configure"]);
  });
  it("rejects missing snapshot before opening a transaction", async () => {
    const x = fixture();
    await expect(
      x.controller.restoreProtocolDefaults({ module: ProtocolModule.CHAT } as never, current),
    ).rejects.toMatchObject({ status: 400 });
    expect(x.prisma.$transaction).not.toHaveBeenCalled();
  });
  it("locks tenant/module and rejects a disabled module before writes", async () => {
    const x = fixture();
    const input = await x.input();
    x.entitlements.assertFeature.mockRejectedValue(Error("MODULE_DISABLED"));
    await expect(x.controller.restoreProtocolDefaults(input, current)).rejects.toThrow(
      "MODULE_DISABLED",
    );
    expect(
      x.tx.$queryRaw.mock.calls.some(([sql]) =>
        sql.strings.join("").includes("pg_advisory_xact_lock"),
      ),
    ).toBe(true);
    expect(x.tx.tenantProtocolConfiguration.upsert).not.toHaveBeenCalled();
    expect(x.rows().get("GLOBAL")).toBe(12);
  });
  it("reads preflight without creating or updating any rows", async () => {
    const x = fixture();
    const state = await x.snapshot();
    expect(state.nextSequence).toBe(901);
    expect(x.tx.tenantProtocolConfiguration.upsert).not.toHaveBeenCalled();
    expect(x.tx.protocolSequenceCounter.upsert).not.toHaveBeenCalled();
    expect(x.audits).toHaveLength(0);
  });
  it("GET protocolSettings exposes a separate read-only restore snapshot with the safe historical next number", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(at);
    const x = fixture();
    Object.assign(x.tx.tenantProtocolConfiguration, {
      findMany: vi.fn().mockResolvedValue([x.configuration()]),
    });
    Object.assign(x.entitlements, {
      getEntitlements: vi.fn().mockResolvedValue({ features: { chat: true, tickets: true } }),
    });
    const result = await x.controller.protocolSettings(current);
    const chat = result.find((row) => row.module === ProtocolModule.CHAT)!;
    expect(chat.restoreDefaults).toMatchObject({
      expectedPeriodKey: "2026",
      expectedSequenceState: expect.stringMatching(/^[a-f0-9]{64}$/),
      nextSequence: 901,
    });
    expect(x.tx.tenantProtocolConfiguration.upsert).not.toHaveBeenCalled();
    expect(x.tx.protocolSequenceCounter.upsert).not.toHaveBeenCalled();
    expect(x.audits).toHaveLength(0);
  });
  it("restores defaults and migrates the largest historical yearly counter without deleting periods", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(at);
    const x = fixture(ProtocolModule.TICKET);
    const result = await x.controller.restoreProtocolDefaults(await x.input(), current);
    expect(result).toMatchObject({
      module: "TICKET",
      format: "SEQUENCE",
      digits: 3,
      yearDigits: 4,
      reset: "NEVER",
      customPattern: null,
      nextSequence: 901,
      preview: "901",
    });
    expect(x.rows().get("GLOBAL")).toBe(900);
    expect(x.rows().get("2025")).toBe(900);
    expect(x.rows().get("2026")).toBe(40);
    expect(x.tx.conversation.create).not.toHaveBeenCalled();
    expect(x.tx.protocolSequenceCounter.deleteMany).not.toHaveBeenCalled();
    expect(x.audits[0]).toMatchObject({
      action: "protocol.configuration_defaults_restored",
      tenantId: "tenant-a",
      metadataJson: {
        before: { format: "YEAR_SEQUENCE" },
        after: { format: "SEQUENCE" },
        nextSequence: 901,
        preservedSequences: true,
      },
    });
  });
  it("preserves daily counters from older days and restores the shared default", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(at);
    const x = fixture(ProtocolModule.TICKET, ProtocolFormat.DATE_SEQUENCE);
    x.rows().clear();
    x.rows().set("2026-11-14", 700);
    x.rows().set("2026-11-15", 20);
    const result = await x.controller.restoreProtocolDefaults(await x.input(), current);
    expect(result).toMatchObject({ module: "TICKET", nextSequence: 701 });
    expect(x.rows().get("2026-11-14")).toBe(700);
    expect(x.entitlements.assertFeature).toHaveBeenCalledWith("tenant-a", "tickets");
  });
  it("uses the issued numeric maximum as a floor even when counters lag behind", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(at);
    const x = fixture(ProtocolModule.TICKET);
    x.issued.push({ tenantId: "tenant-a", module: ProtocolModule.TICKET, protocol: "2000" });
    const result = await x.controller.restoreProtocolDefaults(await x.input(), current);
    expect(result.nextSequence).toBe(2001);
    expect(x.rows().get("GLOBAL")).toBe(2000);
  });
  it("uses the current issued-format floor when it exceeds historical counters", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(at);
    const x = fixture();
    x.issued.push({ tenantId: "tenant-a", module: ProtocolModule.CHAT, protocol: "26.003000" });
    const result = await x.controller.restoreProtocolDefaults(await x.input(), current);
    expect(result.nextSequence).toBe(3001);
  });
  it("never lowers an existing GLOBAL sequence even if current period is smaller", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(at);
    const x = fixture(ProtocolModule.TICKET);
    x.rows().set("GLOBAL", 4000);
    const result = await x.controller.restoreProtocolDefaults(await x.input(), current);
    expect(result.nextSequence).toBe(4001);
    expect(x.rows().get("GLOBAL")).toBe(4000);
  });
  it("restores custom formats even when ordinary advance is unavailable, using a restore-specific snapshot", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(at);
    const x = fixture(ProtocolModule.TICKET, ProtocolFormat.CUSTOM);
    x.setConfiguration({ ...x.configuration(), customPattern: "X{YEAR}{SEQ}" });
    const result = await x.controller.restoreProtocolDefaults(await x.input(), current);
    expect(result).toMatchObject({
      format: "SEQUENCE",
      digits: 3,
      customPattern: null,
      nextSequence: 901,
    });
    expect(result.restoreDefaults.expectedSequenceState).toMatch(/^[a-f0-9]{64}$/);
  });
  it("rejects a stale configuration snapshot without writes", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(at);
    const x = fixture();
    const input = await x.input();
    x.setConfiguration({ ...x.configuration(), digits: 8 });
    await expect(x.controller.restoreProtocolDefaults(input, current)).rejects.toMatchObject({
      status: 409,
    });
    expect(x.rows().get("GLOBAL")).toBe(12);
    expect(x.tx.tenantProtocolConfiguration.upsert).not.toHaveBeenCalled();
  });
  it("rejects stale counter and period snapshots", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(at);
    const x = fixture();
    const input = await x.input();
    x.rows().set("2026", 41);
    await expect(x.controller.restoreProtocolDefaults(input, current)).rejects.toMatchObject({
      status: 409,
    });
    const fresh = await x.input();
    await expect(
      x.controller.restoreProtocolDefaults({ ...fresh, expectedPeriodKey: "2025" }, current),
    ).rejects.toMatchObject({ status: 409 });
    expect(x.rows().get("GLOBAL")).toBe(12);
  });
  it("rejects a snapshot copied from another tenant even with identical configuration and counters", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(at);
    const x = fixture();
    x.counters.set("tenant-other:CHAT", new Map(x.rows()));
    const input = await x.input();
    await expect(
      x.controller.restoreProtocolDefaults(input, {
        ...current,
        tenantId: "tenant-other",
      } as never),
    ).rejects.toMatchObject({ status: 409 });
    expect(x.rows().get("GLOBAL")).toBe(12);
    expect(x.tx.tenantProtocolConfiguration.upsert).not.toHaveBeenCalled();
  });
  it("rejects exhausted counters rather than resetting or overflowing", async () => {
    const x = fixture();
    x.rows().set("2025", MAX_PROTOCOL_SEQUENCE);
    await expect(x.snapshot()).rejects.toMatchObject({ status: 409 });
    expect(x.tx.tenantProtocolConfiguration.upsert).not.toHaveBeenCalled();
  });
  it("rolls back configuration and GLOBAL migration when audit fails", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(at);
    const x = fixture();
    const input = await x.input();
    x.tx.platformAuditLog.create.mockRejectedValue(Error("AUDIT_FAILED"));
    await expect(x.controller.restoreProtocolDefaults(input, current)).rejects.toThrow(
      "AUDIT_FAILED",
    );
    expect(x.configuration().format).toBe("YEAR_SEQUENCE");
    expect(x.rows().get("GLOBAL")).toBe(12);
    expect(x.rows().get("2025")).toBe(900);
    expect(x.audits).toHaveLength(0);
  });
});

it("restores the Chat yearly default without lowering its current-period counter", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(at);
  const x = fixture();
  const result = await x.controller.restoreProtocolDefaults(await x.input(), current);
  expect(result).toMatchObject({
    module: "CHAT",
    format: "YEAR_SEQUENCE",
    reset: "YEARLY",
    yearDigits: 4,
    digits: 3,
    nextSequence: 41,
    preview: "2026.041",
  });
  expect(x.rows().get("2025")).toBe(900);
  expect(x.rows().get("GLOBAL")).toBe(900);
  expect(x.rows().get("2026")).toBe(40);
});
