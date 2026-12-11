import { Logger } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// This suite isolates dispatch completion; it does not certify authorization or provider behavior.
vi.mock("./ai-control", async (original) => ({
  ...(await original<typeof import("./ai-control")>()),
  aiActor: vi
    .fn()
    .mockResolvedValue({ tenantId: "tenant-test", membershipId: "actor-test", permissions: [] }),
  assertAiDispatch: vi.fn().mockResolvedValue(undefined),
}));
import { AiRuntimeService } from "./ai-runtime.service";
import { AiRuntimeWorker } from "./ai-runtime.worker";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function fixture(twoConversations = false) {
  const dispatch = deferred<boolean>();
  const reachedDispatch = deferred<void>();
  let pendingToken: string | null = null;
  let lastProcessedMessageId: string | null = null;
  const control = () => ({
    controller: "COPILOT",
    agentId: "agent-test",
    actorMembershipId: "actor-test",
    revision: 1,
    automaticSuspended: false,
    respondImmediately: false,
    idleAttemptMessageId: null,
    pendingToken,
    lastProcessedMessageId,
    failureCount: 0,
  });
  const conversation = {
    id: "conversation-test",
    connectionId: "connection-test",
    status: "EM_ANDAMENTO",
    assignedMembershipId: "actor-test",
    lead: null,
  };
  const message = {
    id: "message-created",
    tenantId: "tenant-test",
    conversationId: conversation.id,
    direction: "OUTBOUND",
    status: "QUEUED",
  };
  const db = {
    aiAgent: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: "agent-test",
          tenantId: "tenant-test",
          functionality: "COPILOT",
          settingsJson: {},
          model: "synthetic-model",
          instructions: "synthetic instructions",
          connection: { id: "ai-connection-test", provider: "OPENAI" },
        },
      ]),
    },
    aiConversationControl: {
      findMany: vi.fn().mockResolvedValue([{ conversationId: conversation.id }]),
      findUnique: vi.fn(
        async (args?: { where?: { tenantId_conversationId?: { conversationId?: string } } }) => ({
          ...control(),
          ...(args?.where?.tenantId_conversationId?.conversationId === "conversation-second"
            ? { lastProcessedMessageId: null }
            : {}),
        }),
      ),
      updateMany: vi.fn(async ({ data }: { data: { pendingToken?: string | null } }) => {
        if (Object.hasOwn(data, "pendingToken")) pendingToken = data.pendingToken ?? null;
        return { count: 1 };
      }),
      update: vi.fn(
        async ({
          data,
        }: {
          data: { lastProcessedMessageId?: string; pendingToken?: string | null };
        }) => {
          lastProcessedMessageId = data.lastProcessedMessageId ?? lastProcessedMessageId;
          if (Object.hasOwn(data, "pendingToken")) pendingToken = data.pendingToken ?? null;
          return control();
        },
      ),
    },
    conversation: {
      findMany: vi
        .fn()
        .mockResolvedValue(
          twoConversations
            ? [conversation, { ...conversation, id: "conversation-second" }]
            : [conversation],
        ),
      findFirst: vi.fn().mockResolvedValue(conversation),
      update: vi.fn().mockResolvedValue(conversation),
    },
    nativeCall: { findFirst: vi.fn().mockResolvedValue(null) },
    message: {
      findFirst: vi.fn(async ({ where }: { where: { status?: unknown } }) =>
        where.status === "FAILED"
          ? null
          : {
              id: "message-inbound",
              direction: "INBOUND",
              createdAt: new Date("2026-12-10T00:00:00Z"),
            },
      ),
      create: vi.fn().mockResolvedValue(message),
    },
    outboxEvent: { create: vi.fn().mockResolvedValue({ id: "outbox-test" }) },
    aiExecution: {
      create: vi.fn().mockResolvedValue({ id: "execution-test" }),
      update: vi.fn().mockResolvedValue({}),
    },
    $queryRaw: vi.fn().mockResolvedValue([]),
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation((work: (tx: unknown) => unknown) => work(db));
  const ai = {
    authorizedContext: vi
      .fn()
      .mockResolvedValue({ messages: [], callTranscripts: [], prior: [], warnings: [] }),
  };
  const providers = { generate: vi.fn().mockResolvedValue({ reply: "Resposta fictícia." }) };
  const credentials = { decrypt: vi.fn().mockReturnValue("synthetic-key") };
  const realtime = { publishMessageCreated: vi.fn(), publishConversationUpdated: vi.fn() };
  const outbox = {
    dispatchMessage: vi.fn(() => {
      reachedDispatch.resolve();
      return dispatch.promise;
    }),
  };
  const runtime = new AiRuntimeService(
    db as never,
    ai as never,
    providers as never,
    credentials as never,
    realtime as never,
    outbox as never,
  );
  return { runtime, db, providers, outbox, dispatch, reachedDispatch, message };
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw Error("External network forbidden");
    }),
  );
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("AI runtime dispatch completion", () => {
  it.each(["false", "throw"])(
    "denies a runtime unit before queries when admission is %s",
    async (mode) => {
      const f = fixture();
      await f.runtime.runOnce(new Date(), () => {
        if (mode === "throw") throw Error("synthetic");
        return false;
      });
      expect(f.db.aiAgent.findMany).not.toHaveBeenCalled();
      expect(f.providers.generate).not.toHaveBeenCalled();
    },
  );

  it("finishes an admitted generation but denies the next conversation after admission ends", async () => {
    const f = fixture(true);
    let allowed = true;
    const generation = deferred<{ reply: string }>();
    const entered = deferred<void>();
    f.providers.generate.mockImplementationOnce(() => {
      entered.resolve();
      return generation.promise;
    });
    const run = f.runtime.runOnce(new Date("2026-12-10T00:01:00Z"), () => allowed);
    await entered.promise;
    allowed = false;
    generation.resolve({ reply: "Resposta fictícia." });
    await f.reachedDispatch.promise;
    expect(f.db.message.create).toHaveBeenCalledOnce();
    f.dispatch.resolve(true);
    await run;
    expect(f.providers.generate).toHaveBeenCalledOnce();
    const claims = f.db.aiConversationControl.updateMany.mock.calls.filter(
      ([arg]) => arg.data.pendingToken,
    );
    expect(claims).toHaveLength(1);
    expect(f.db.aiExecution.update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "COMPLETED" }) }),
    );
    expect(f.outbox.dispatchMessage).toHaveBeenCalledOnce();
  });

  it.each([true, false])(
    "keeps runOnce pending until dispatch resolves (%s), without recreating persisted work",
    async (result) => {
      const f = fixture();
      const done = vi.fn();
      const run = f.runtime.runOnce(new Date("2026-12-10T00:01:00Z")).then(done);
      await f.reachedDispatch.promise;
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(done).not.toHaveBeenCalled();
      expect(f.db.message.create).toHaveBeenCalledOnce();
      expect(f.db.outboxEvent.create).toHaveBeenCalledOnce();
      expect(f.db.aiExecution.update).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: "COMPLETED", errorCode: null }),
        }),
      );
      f.dispatch.resolve(result);
      await run;
      expect(done).toHaveBeenCalledOnce();
      await f.runtime.runOnce(new Date("2026-12-10T00:01:00Z"));
      expect(f.db.message.create).toHaveBeenCalledOnce();
      expect(f.db.outboxEvent.create).toHaveBeenCalledOnce();
      expect(f.outbox.dispatchMessage).toHaveBeenCalledExactlyOnceWith(f.message.id);
    },
  );

  it("waits for rejection, keeps persisted work completed and logs only the existing safe warning", async () => {
    const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
    const f = fixture();
    const done = vi.fn();
    const run = f.runtime.runOnce(new Date("2026-12-10T00:01:00Z")).then(done);
    await f.reachedDispatch.promise;
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(done).not.toHaveBeenCalled();
    f.dispatch.reject(Error("private Redis credential and customer content"));
    await run;
    expect(done).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledExactlyOnceWith("AI_OUTBOX_DISPATCH_PENDING");
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/private|credential|customer/);
    expect(f.db.aiExecution.update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "COMPLETED" }) }),
    );
    expect(f.db.message.create).toHaveBeenCalledOnce();
    expect(f.db.outboxEvent.create).toHaveBeenCalledOnce();
    expect(f.outbox.dispatchMessage).toHaveBeenCalledOnce();
    await f.runtime.runOnce(new Date("2026-12-10T00:01:00Z"));
    expect(f.outbox.dispatchMessage).toHaveBeenCalledOnce();
  });

  it("keeps worker shutdown pending through real runOnce dispatch completion", async () => {
    vi.useFakeTimers();
    vi.stubEnv("TRIXUS_INACTIVITY_PROCESSOR_ENABLED", "true");
    const f = fixture();
    const worker = new AiRuntimeWorker(f.runtime);
    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(5000);
    await f.reachedDispatch.promise;
    const done = vi.fn();
    const closing = worker.onModuleDestroy().then(done);
    await vi.advanceTimersByTimeAsync(15000);
    expect(done).not.toHaveBeenCalled();
    expect(f.providers.generate).toHaveBeenCalledOnce();
    f.dispatch.resolve(true);
    await closing;
    expect(done).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(10000);
    expect(f.providers.generate).toHaveBeenCalledOnce();
    expect(f.outbox.dispatchMessage).toHaveBeenCalledOnce();
  });
});
