import "reflect-metadata";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Test, type TestingModule } from "@nestjs/testing";
import { MessagingHistoryImportService } from "../messaging/messaging-history-import.service";
import { MessagingServicePauseService } from "../messaging/messaging-service-pause.service";
import { MessagingMediaCleanupService } from "../messaging/messaging-media-cleanup.service";
import { MessagingPendingStatusWorker } from "../messaging/messaging-pending-status.worker";
import { ChatMaintenanceModule } from "./chat-maintenance.module";

import { PrismaService } from "../prisma/prisma.service";
import { EvolutionClient } from "../messaging/evolution/evolution.client";
import { EvolutionWebhookTranslator } from "../messaging/evolution/evolution-webhook.translator";
import { MessagingInboundService } from "../messaging/messaging-inbound.service";
import { MessagingReactionService } from "../messaging/messaging-reaction.service";
import { MessagingStatusService } from "../messaging/messaging-status.service";
import { MessagingMediaStorageService } from "../messaging/media/messaging-media-storage.service";
import { RealtimePublisher } from "../realtime/realtime.publisher";
import { admittedChatMaintenanceModule } from "./chat-maintenance.main";

const raw = (gate?: () => boolean) => {
  const find = vi.fn().mockResolvedValue([]);
  const prisma = {
    messagingHistoryImport: { findMany: find },
    messagingConnection: { findMany: vi.fn().mockResolvedValue([]) },
  };
  const history = new MessagingHistoryImportService(
    prisma as never,
    {} as never,
    {} as never,
    {} as never,
    undefined,
    gate,
  );
  const replay = new MessagingServicePauseService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    undefined,
    gate,
  );
  const media = new MessagingMediaCleanupService({} as never, {} as never, gate);
  const pendingRun = vi.fn().mockResolvedValue(undefined);
  const pending = new MessagingPendingStatusWorker({ processPending: pendingRun } as never, gate);
  const replayRun = vi.spyOn(replay, "drain").mockResolvedValue(undefined);
  const mediaRun = vi
    .spyOn(media, "processPending")
    .mockResolvedValue({ scanned: 0, processed: 0 });
  return { history, replay, media, pending, runs: [find, replayRun, mediaRun, pendingRun] };
};
let context: TestingModule | undefined;
afterEach(async () => {
  await context?.close();
  context = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
function enabled() {
  vi.useFakeTimers();
  for (const name of [
    "TRIXUS_HISTORY_IMPORT_WORKER_ENABLED",
    "TRIXUS_DEFERRED_REPLAY_WORKER_ENABLED",
    "TRIXUS_CHAT_MAINTENANCE_ENABLED",
    "TRIXUS_PENDING_STATUS_WORKER_ENABLED",
  ])
    vi.stubEnv(name, "true");
}
async function start(w: ReturnType<typeof raw>) {
  await w.history.onModuleInit();
  w.replay.onModuleInit();
  w.media.onApplicationBootstrap();
  w.pending.onApplicationBootstrap();
  await vi.advanceTimersByTimeAsync(0);
}
async function stop(w: ReturnType<typeof raw>) {
  await Promise.all([
    w.history.onModuleDestroy(),
    w.replay.onModuleDestroy(),
    w.media.onModuleDestroy(),
    w.pending.onModuleDestroy(),
  ]);
}
describe("ChatMaintenance timer admission", () => {
  it.each([
    () => false,
    () => {
      throw Error("synthetic gate failure");
    },
  ])("blocks bootstrap before any worker work", async (gate) => {
    enabled();
    const w = raw(gate);
    await start(w);
    await vi.advanceTimersByTimeAsync(60000);
    for (const run of w.runs) expect(run).not.toHaveBeenCalled();
    await stop(w);
  });
  it("preserves legacy standalone startup when no callback is supplied", async () => {
    enabled();
    const w = raw();
    await start(w);
    for (const run of w.runs) expect(run).toHaveBeenCalledOnce();
    await stop(w);
  });
  it("blocks later polls after lease loss and resumes on existing cadence", async () => {
    enabled();
    let allowed = true;
    const w = raw(() => allowed);
    await start(w);
    const initial = w.runs.map((run) => run.mock.calls.length);
    allowed = false;
    await vi.advanceTimersByTimeAsync(60000);
    expect(w.runs.map((run) => run.mock.calls.length)).toEqual(initial);
    allowed = true;
    await vi.advanceTimersByTimeAsync(30000);
    for (let i = 0; i < w.runs.length; i++)
      expect(w.runs[i].mock.calls.length).toBeGreaterThan(initial[i]);
    await stop(w);
  });
  it.each(["lease-loss", "shutdown"])(
    "does not create a late interval after deferred bootstrap %s",
    async (reason) => {
      enabled();
      let allowed = true;
      let resolveLookup!: (rows: never[]) => void;
      const deferred = new Promise<never[]>((resolve) => {
        resolveLookup = resolve;
      });
      const imports = vi.fn().mockReturnValue(deferred);
      const connections = vi.fn().mockResolvedValue([]);
      const history = new MessagingHistoryImportService(
        {
          messagingHistoryImport: { findMany: imports },
          messagingConnection: { findMany: connections },
        } as never,
        {} as never,
        {} as never,
        {} as never,
        undefined,
        () => allowed,
      );
      const starting = history.onModuleInit();
      expect(imports).toHaveBeenCalledOnce();
      if (reason === "shutdown") await history.onModuleDestroy();
      else allowed = false;
      resolveLookup([]);
      await starting;
      expect(connections).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
      await history.onModuleDestroy();
    },
  );
  it("drains admitted work and never starts another round during shutdown", async () => {
    enabled();
    let allowed = true;
    const w = raw(() => allowed);
    let finish!: () => void;
    const blocked = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const replay = vi.mocked(w.replay.drain).mockImplementation(() => blocked);
    const media = vi
      .mocked(w.media.processPending)
      .mockImplementation(() => blocked.then(() => ({ scanned: 0, processed: 0 })));
    w.runs[3].mockImplementation(() => blocked);
    const history = vi
      .spyOn(w.history as unknown as { run(id: string): Promise<void> }, "run")
      .mockImplementation(() => blocked);
    await start(w);
    (w.history as unknown as { enqueue(id: string): void }).enqueue("admitted-job");
    await vi.advanceTimersByTimeAsync(250);
    allowed = false;
    let closed = false;
    const closing = stop(w).then(() => {
      closed = true;
    });
    await Promise.resolve();
    expect(closed).toBe(false);
    finish();
    await closing;
    allowed = true;
    await vi.advanceTimersByTimeAsync(60000);
    for (const run of [history, replay, media, w.runs[3]]) expect(run).toHaveBeenCalledOnce();
  });
  it("does not run a queued history timeout after lease loss and permits later rescheduling", async () => {
    enabled();
    let allowed = true;
    const w = raw(() => allowed);
    const run = vi
      .spyOn(w.history as unknown as { run(id: string): Promise<void> }, "run")
      .mockResolvedValue(undefined);
    const enqueue = (id: string) =>
      (w.history as unknown as { enqueue(id: string): void }).enqueue(id);
    enqueue("synthetic-job");
    allowed = false;
    await vi.advanceTimersByTimeAsync(250);
    expect(run).not.toHaveBeenCalled();
    allowed = true;
    enqueue("synthetic-job");
    await vi.advanceTimersByTimeAsync(250);
    expect(run).toHaveBeenCalledOnce();
    await stop(w);
  });
});
const preparedGates: Array<(() => boolean) | undefined> = [
  undefined,
  () => false,
  () => true,
  () => {
    throw Error("synthetic gate failure");
  },
];
describe("prepared maintenance module", () => {
  it("registers the entry callback before hooks", () => {
    let allowed = true;
    const wrapper = admittedChatMaintenanceModule(() => allowed);
    const [registered] = Reflect.getMetadata("imports", wrapper) as Array<
      ReturnType<typeof ChatMaintenanceModule.register>
    >;
    const provider = registered.providers?.find(
      (entry) => typeof entry === "object" && "useValue" in entry,
    ) as { useValue: () => boolean };
    expect(provider.useValue()).toBe(true);
    allowed = false;
    expect(provider.useValue()).toBe(false);
  });
  it("rejects raw composition without the required token", async () => {
    await expect(
      Test.createTestingModule({ providers: [ChatMaintenanceModule] }).compile(),
    ).rejects.toThrow();
  });
  it.each(preparedGates)("injects live admission before worker lifecycle", async (gate) => {
    enabled();
    let allowed = true;
    let initiallyAdmitted = false;
    try {
      initiallyAdmitted = gate?.() === true;
    } catch {
      // A throwing admission gate is denied, exactly like a false result.
    }
    const registered = ChatMaintenanceModule.register(gate && (() => allowed && gate()));
    // Imported infrastructure is intentionally absent: every collaborator is a mock.
    const providers = registered.providers ?? [];
    const find = vi.fn().mockResolvedValue([]);
    const status = vi.fn().mockResolvedValue(undefined);
    context = await Test.createTestingModule({
      providers: [
        ...providers,
        {
          provide: PrismaService,
          useValue: {
            messagingHistoryImport: { findMany: find },
            messagingConnection: { findMany: vi.fn().mockResolvedValue([]) },
          },
        },
        { provide: MessagingStatusService, useValue: { processPending: status } },
        ...[
          EvolutionClient,
          EvolutionWebhookTranslator,
          MessagingInboundService,
          MessagingReactionService,
          MessagingMediaStorageService,
          RealtimePublisher,
        ].map((provide) => ({ provide, useValue: {} })),
      ],
    }).compile();
    const replay = vi
      .spyOn(context.get(MessagingServicePauseService), "drain")
      .mockResolvedValue(undefined);
    const media = vi
      .spyOn(context.get(MessagingMediaCleanupService), "processPending")
      .mockResolvedValue({ scanned: 0, processed: 0 });
    await context.init();
    await vi.advanceTimersByTimeAsync(0);
    for (const run of [find, status, replay, media])
      expect(run).toHaveBeenCalledTimes(initiallyAdmitted ? 1 : 0);
    allowed = false;
    await vi.advanceTimersByTimeAsync(60000);
    for (const run of [find, status, replay, media])
      expect(run).toHaveBeenCalledTimes(initiallyAdmitted ? 1 : 0);
  });
});
