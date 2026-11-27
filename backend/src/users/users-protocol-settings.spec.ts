import { describe, expect, it, vi } from "vitest";
import { ProtocolFormat, ProtocolModule, ProtocolReset } from "../generated/prisma";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { UsersController, UpdateProtocolSettingsDto } from "./users.controller";

function transactional<T extends object>(prisma: T) {
  return Object.assign(prisma, {
    $queryRaw: vi.fn().mockResolvedValue([]),
    $transaction: vi.fn(async (cb: (tx: unknown) => unknown) => cb(prisma)),
  });
}

describe("UsersController protocol settings", () => {
  it("requires confirmation when the first custom configuration changes an already-used default", async () => {
    const prisma = {
      tenantProtocolConfiguration: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn(),
      },
      conversation: { count: vi.fn().mockResolvedValue(1) },
      ticket: { count: vi.fn() },
      protocolSequenceCounter: { findUnique: vi.fn().mockResolvedValue(null) },
    };
    const controller = new UsersController(transactional(prisma) as never, {} as never);

    await expect(
      controller.updateProtocolSettings(
        {
          module: ProtocolModule.CHAT,
          format: ProtocolFormat.YEAR_SEQUENCE,
          digits: 6,
          reset: ProtocolReset.YEARLY,
        },
        { tenantId: "tenant-a", permissions: ["chat.configure", "tickets.configure"] } as never,
      ),
    ).resolves.toMatchObject({ confirmationRequired: true });

    expect(prisma.conversation.count).toHaveBeenCalledWith({
      where: { tenantId: "tenant-a", protocol: { not: null } },
    });
    expect(prisma.tenantProtocolConfiguration.upsert).not.toHaveBeenCalled();
  });

  it("enforces the reset period for predefined formats", async () => {
    const prisma = {
      tenantProtocolConfiguration: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn().mockImplementation(({ create }) => Promise.resolve(create)),
      },
      conversation: { count: vi.fn().mockResolvedValue(0) },
      ticket: { count: vi.fn() },
      protocolSequenceCounter: { findUnique: vi.fn().mockResolvedValue(null) },
    };
    const controller = new UsersController(transactional(prisma) as never, {} as never);

    await controller.updateProtocolSettings(
      {
        module: ProtocolModule.CHAT,
        format: ProtocolFormat.YEAR_MONTH_SEQUENCE,
        digits: 2,
        reset: ProtocolReset.NEVER,
      },
      { tenantId: "tenant-a", permissions: ["chat.configure", "tickets.configure"] } as never,
    );

    expect(prisma.tenantProtocolConfiguration.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ digits: 2, reset: ProtocolReset.MONTHLY }),
        update: expect.objectContaining({ digits: 2, reset: ProtocolReset.MONTHLY }),
      }),
    );
  });
  it("accepts DAILY through the request DTO only for DATE_SEQUENCE", async () => {
    const dto = {
      module: ProtocolModule.CHAT,
      format: ProtocolFormat.DATE_SEQUENCE,
      digits: 3,
      reset: "DAILY",
    };
    expect(await validate(plainToInstance(UpdateProtocolSettingsDto, dto))).toEqual([]);
    const errors = await validate(
      plainToInstance(UpdateProtocolSettingsDto, {
        ...dto,
        format: ProtocolFormat.CUSTOM,
        customPattern: "{DATE}.{SEQ}",
      }),
    );
    expect(errors.some((error) => error.property === "reset")).toBe(true);
  });

  it("returns derived DAILY while persisting the compatible NEVER database value", async () => {
    const prisma = {
      tenantProtocolConfiguration: {
        findUnique: vi.fn().mockResolvedValue({
          format: ProtocolFormat.DATE_SEQUENCE,
          digits: 3,
          reset: ProtocolReset.NEVER,
          customPattern: null,
        }),
        upsert: vi.fn().mockImplementation(({ create }) => Promise.resolve(create)),
      },
      conversation: { count: vi.fn() },
      protocolSequenceCounter: { findUnique: vi.fn().mockResolvedValue(null) },
      $queryRaw: vi.fn().mockResolvedValue([{ lastNumber: 30 }]),
    };
    const controller = new UsersController(transactional(prisma) as never, {} as never);
    const result = await controller.updateProtocolSettings(
      {
        module: ProtocolModule.CHAT,
        format: ProtocolFormat.DATE_SEQUENCE,
        digits: 3,
        reset: "DAILY",
      },
      { tenantId: "tenant-a", permissions: ["chat.configure", "tickets.configure"] } as never,
    );
    expect(result).toMatchObject({ reset: "DAILY", confirmationRequired: false });
    expect(prisma.tenantProtocolConfiguration.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ reset: ProtocolReset.NEVER }),
        update: expect.objectContaining({ reset: ProtocolReset.NEVER }),
      }),
    );
    expect(prisma.conversation.count).not.toHaveBeenCalled();
  });

  it("rejects DAILY for custom patterns before any persistence", async () => {
    const prisma = { tenantProtocolConfiguration: { findUnique: vi.fn(), upsert: vi.fn() } };
    const controller = new UsersController(transactional(prisma) as never, {} as never);
    await expect(
      controller.updateProtocolSettings(
        {
          module: ProtocolModule.CHAT,
          format: ProtocolFormat.CUSTOM,
          digits: 3,
          reset: "DAILY",
          customPattern: "{DATE}.{SEQ}",
        },
        { tenantId: "tenant-a", permissions: ["chat.configure", "tickets.configure"] } as never,
      ),
    ).rejects.toMatchObject({ status: 400 });
    expect(prisma.tenantProtocolConfiguration.findUnique).not.toHaveBeenCalled();
    expect(prisma.tenantProtocolConfiguration.upsert).not.toHaveBeenCalled();
  });
});

it("accepts only a two- or four-digit year", async () => {
  for (const width of [2, 4])
    expect(
      await validate(
        plainToInstance(UpdateProtocolSettingsDto, {
          module: ProtocolModule.CHAT,
          format: ProtocolFormat.YEAR_SEQUENCE,
          digits: 4,
          reset: ProtocolReset.YEARLY,
          yearDigits: width,
        }),
      ),
    ).toEqual([]);
  expect(
    (
      await validate(
        plainToInstance(UpdateProtocolSettingsDto, {
          module: ProtocolModule.CHAT,
          format: ProtocolFormat.YEAR_SEQUENCE,
          digits: 4,
          reset: ProtocolReset.YEARLY,
          yearDigits: 3,
        }),
      )
    ).some((error) => error.property === "yearDigits"),
  ).toBe(true);
});

describe("explicit sequence advance controller", () => {
  const current = {
    permissions: ["chat.configure", "tickets.configure"],
    tenantId: "tenant-a",
    userId: "actor",
    platformRole: "USER",
  } as never;
  function setup() {
    let last = 10;
    const config = {
      module: ProtocolModule.CHAT,
      format: ProtocolFormat.SEQUENCE,
      digits: 6,
      yearDigits: 4,
      reset: ProtocolReset.NEVER,
      customPattern: null,
    };
    const tx = {
      tenantProtocolConfiguration: {
        findUnique: vi.fn().mockResolvedValue(config),
        upsert: vi.fn().mockResolvedValue(config),
      },
      protocolSequenceCounter: {
        upsert: vi.fn(),
        findUnique: vi.fn(async () => ({ lastNumber: last })),
        update: vi.fn(async ({ data }: { data: { lastNumber: number } }) => {
          last = data.lastNumber;
        }),
      },
      conversation: { findFirst: vi.fn().mockResolvedValue(null) },
      ticket: { findFirst: vi.fn().mockResolvedValue(null) },
      $queryRaw: vi.fn(async () => []),
      platformAuditLog: { create: vi.fn().mockResolvedValue({ id: "audit" }) },
    };
    const prisma = {
      ...tx,
      $transaction: vi.fn(async <T>(cb: (transaction: typeof tx) => Promise<T>) => {
        const before = last;
        try {
          return await cb(tx);
        } catch (error) {
          last = before;
          throw error;
        }
      }),
    };
    const entitlements = { assertFeature: vi.fn().mockResolvedValue(undefined) };
    return {
      tx,
      prisma,
      entitlements,
      config,
      last: () => last,
      controller: new UsersController(prisma as never, entitlements as never),
    };
  }
  it("refuses a simultaneous format change before writing the counter", async () => {
    const x = setup();
    await expect(
      x.controller.updateProtocolSettings(
        { ...x.config, digits: 8, nextSequence: 100, confirmSequenceAdvance: true },
        current,
      ),
    ).rejects.toMatchObject({ status: 400 });
    expect(x.tx.protocolSequenceCounter.upsert).not.toHaveBeenCalled();
  });
  it("requires module availability even when settings.manage admitted the route", async () => {
    const x = setup();
    x.entitlements.assertFeature.mockRejectedValue(Error("MODULE_DISABLED") as never);
    await expect(
      x.controller.updateProtocolSettings({ ...x.config, nextSequence: 100 }, current),
    ).rejects.toThrow("MODULE_DISABLED");
    expect(x.tx.protocolSequenceCounter.upsert).not.toHaveBeenCalled();
  });
  it("audits the advance inside the same transaction and propagates audit failure", async () => {
    const { readProtocolSequenceState } = await import("../common/protocol-advance");
    const x = setup();
    const state = await readProtocolSequenceState(x.tx as never, "tenant-a", x.config);
    x.tx.platformAuditLog.create.mockRejectedValue(Error("AUDIT_FAILED") as never);
    await expect(
      x.controller.updateProtocolSettings(
        {
          ...x.config,
          nextSequence: 100,
          confirmSequenceAdvance: true,
          expectedPeriodKey: state.sequencePeriodKey,
          expectedSequenceState: state.sequenceState,
        },
        current,
      ),
    ).rejects.toThrow("AUDIT_FAILED");
    expect(x.tx.platformAuditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "protocol.sequence_advanced",
          tenantId: "tenant-a",
          metadataJson: expect.objectContaining({ previousNextSequence: 11, nextSequence: 100 }),
        }),
      }),
    );
    expect(x.last()).toBe(10);
  });
});
