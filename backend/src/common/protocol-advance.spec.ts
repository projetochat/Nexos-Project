import type { Prisma } from "../generated/prisma";
import { describe, it, expect, vi } from "vitest";
import {
  advanceProtocolSequence,
  readProtocolSequenceState,
  readAvailableProtocolSequenceState,
  protocolIssuedPattern,
} from "./protocol-advance";
import { defaultProtocolConfig, formatProtocol } from "./protocol-numbering";
import { ProtocolModule, ProtocolFormat } from "../generated/prisma";
const at = new Date("2026-11-13T12:00:00Z"),
  config = {
    ...defaultProtocolConfig(ProtocolModule.CHAT),
    format: ProtocolFormat.SEQUENCE,
    reset: "NEVER" as const,
  };
function fixture(current = 10, issued = 20, legacy = 15) {
  let last = current;
  const tx = {
    tenantProtocolConfiguration: {
      findUnique: vi.fn().mockResolvedValue(config),
      upsert: vi.fn().mockResolvedValue(config),
    },
    protocolSequenceCounter: {
      findUnique: vi.fn(async () => ({ lastNumber: last })),
      upsert: vi.fn(),
      update: vi.fn(async ({ data }: { data: { lastNumber: number } }) => {
        last = data.lastNumber;
      }),
    },
    $queryRaw: vi.fn(async (query: Prisma.Sql) =>
      query.sql.includes("AS maximum")
        ? [{ maximum: issued }]
        : query.sql.includes("conversation_protocol_counters")
          ? [{ lastNumber: legacy }]
          : [],
    ),
    conversation: { findFirst: vi.fn().mockResolvedValue(null) },
    ticket: { findFirst: vi.fn().mockResolvedValue(null) },
  };
  return tx;
}
describe("explicit protocol advance", () => {
  it("GET metadata reads the highest floor without allocating", async () => {
    const tx = fixture();
    const state = await readProtocolSequenceState(tx as never, "tenant", config, at);
    expect(state.nextSequence).toBe(21);
    expect(state.sequencePeriodKey).toBe("GLOBAL");
    expect(state.sequenceState).toMatch(/^[a-f0-9]{64}$/);
    expect(tx.protocolSequenceCounter.upsert).not.toHaveBeenCalled();
    expect(tx.protocolSequenceCounter.update).not.toHaveBeenCalled();
  });
  it("locks same counter, saves N-1 and does not create a business record", async () => {
    const tx = fixture();
    const state = await readProtocolSequenceState(tx as never, "tenant", config, at);
    const result = await advanceProtocolSequence(
      tx as never,
      "tenant",
      config,
      {
        nextSequence: 100,
        confirmSequenceAdvance: true,
        expectedPeriodKey: state.sequencePeriodKey,
        expectedSequenceState: state.sequenceState,
      },
      at,
    );
    expect(result.nextSequence).toBe(100);
    expect(tx.protocolSequenceCounter.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { lastNumber: 99 } }),
    );
    expect(tx.$queryRaw.mock.calls.some(([query]) => query.sql.includes("FOR UPDATE"))).toBe(true);
    expect(
      tx.$queryRaw.mock.calls.some(([query]) => query.sql.includes("pg_advisory_xact_lock")),
    ).toBe(true);
  });
  it.each([0, -1, 1.1, 2147483648, NaN])("rejects invalid number %s", async (nextSequence) => {
    await expect(
      advanceProtocolSequence(
        fixture() as never,
        "tenant",
        config,
        { nextSequence, confirmSequenceAdvance: true },
        at,
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
  it.each(["confirmation", "period", "snapshot", "noop", "regression", "existing", "config"])(
    "fails closed for %s",
    async (mode) => {
      const tx = fixture();
      const state = await readProtocolSequenceState(tx as never, "tenant", config, at);
      const input = {
        nextSequence: 100,
        confirmSequenceAdvance: true,
        expectedPeriodKey: state.sequencePeriodKey,
        expectedSequenceState: state.sequenceState,
      };
      if (mode === "confirmation") input.confirmSequenceAdvance = false;
      if (mode === "period") input.expectedPeriodKey = "2026-11-12";
      if (mode === "snapshot") input.expectedSequenceState = "stale";
      if (mode === "noop") input.nextSequence = 21;
      if (mode === "regression") input.nextSequence = 1;
      if (mode === "existing")
        tx.conversation.findFirst.mockResolvedValue({ id: "issued" } as never);
      if (mode === "config")
        tx.tenantProtocolConfiguration.findUnique.mockResolvedValue({ ...config, digits: 7 });
      await expect(
        advanceProtocolSequence(tx as never, "tenant", config, input, at),
      ).rejects.toMatchObject({ status: mode === "confirmation" ? 400 : 409 });
      expect(tx.protocolSequenceCounter.update).not.toHaveBeenCalled();
    },
  );
  it("escapes custom literals, repeats SEQ and includes full/short years", () => {
    const custom = {
      ...config,
      format: ProtocolFormat.CUSTOM,
      customPattern: "A[.{YEAR}.{SEQ}+{SEQ}",
    };
    const regex = new RegExp(protocolIssuedPattern(custom, at));
    expect(regex.test(formatProtocol(custom, 12, at))).toBe(true);
    expect(regex.test(formatProtocol({ ...custom, yearDigits: 2 }, 12, at))).toBe(true);
    expect(regex.test("Axx2026.000012+000012")).toBe(false);
    expect(regex.test("A[.2026.000012+000013")).toBe(false);
  });
  it("respects DAILY UTC period across midnight", () => {
    const daily = { ...config, format: ProtocolFormat.DATE_SEQUENCE, reset: "DAILY" as const };
    expect(new RegExp(protocolIssuedPattern(daily, at)).test("261113.0042")).toBe(true);
    expect(new RegExp(protocolIssuedPattern(daily, at)).test("20261112.0042")).toBe(false);
  });
});

describe("ambiguous adjacent custom year and sequence", () => {
  it.each(["{YEAR}{SEQ}", "{SEQ}{YEAR}", "{DATE}{SEQ}", "{YEAR}0{SEQ}", "{YEAR}{MONTH}{SEQ}"])(
    "refuses advance metadata for %s without changing legacy formatting",
    async (customPattern) => {
      const custom = { ...config, format: ProtocolFormat.CUSTOM, customPattern };
      expect(formatProtocol(custom, 12, at)).toBeTruthy();
      await expect(
        readProtocolSequenceState(fixture() as never, "tenant", custom, at),
      ).rejects.toMatchObject({ status: 400 });
    },
  );
});

it("omits GET action tokens at Int exhaustion", async () => {
  const tx = fixture(2147483647, 0, 0);
  const state = await readAvailableProtocolSequenceState(tx as never, "tenant", config, at);
  expect(state).not.toHaveProperty("nextSequence");
  expect(state).not.toHaveProperty("sequenceState");
  expect(state).toHaveProperty("sequenceAdvanceUnavailableReason");
  expect(tx.protocolSequenceCounter.upsert).not.toHaveBeenCalled();
});

describe("non-daily allocation agrees with safe preview floor", () => {
  it.each([ProtocolModule.CHAT, ProtocolModule.TICKET])(
    "allocates above issued/legacy with missing %s counter",
    async (module) => {
      const { nextProtocol } = await import("./protocol-numbering");
      const saved = { ...config, module };
      let last: number | null = null;
      const tx = {
        tenantProtocolConfiguration: { findUnique: vi.fn().mockResolvedValue(saved) },
        protocolSequenceCounter: {
          findUnique: vi.fn(async () => (last === null ? null : { lastNumber: last })),
          upsert: vi.fn(),
        },
        conversationProtocolCounter: { upsert: vi.fn() },
        conversation: { findFirst: vi.fn().mockResolvedValue(null) },
        ticket: { findFirst: vi.fn().mockResolvedValue(null) },
        $queryRaw: vi.fn(async (query: Prisma.Sql) => {
          if (query.sql.includes('INSERT INTO "protocol_sequence_counters"')) {
            last = Math.max(last ?? 0, Number(query.values[3]));
            return [{ lastNumber: last }];
          }
          if (query.sql.includes("AS maximum")) return [{ maximum: 42 }];
          if (query.sql.includes("protocol_counters")) return [{ lastNumber: 30 }];
          return [];
        }),
      };
      const state = await readProtocolSequenceState(tx as never, "tenant", saved, at);
      expect(state.nextSequence).toBe(43);
      expect(await nextProtocol(tx as never, "tenant", module, at)).toEqual({
        protocol: "043",
        sequence: 43,
      });
      expect(tx.protocolSequenceCounter.upsert).not.toHaveBeenCalled();
      const allocation = tx.$queryRaw.mock.calls.find(([query]) =>
        query.sql.includes("INSERT INTO"),
      )?.[0] as Prisma.Sql;
      expect(allocation.sql).toContain("GREATEST");
      expect(allocation.sql).toContain("RETURNING");
    },
  );
  it("returns an unavailable reason without reads for ambiguous custom availability", async () => {
    const tx = fixture();
    const custom = { ...config, format: ProtocolFormat.CUSTOM, customPattern: "{YEAR}{SEQ}" };
    const result = await readAvailableProtocolSequenceState(tx as never, "tenant", custom, at);
    expect(result).toHaveProperty("sequenceAdvanceUnavailableReason");
    expect(result).not.toHaveProperty("sequenceState");
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });
});
