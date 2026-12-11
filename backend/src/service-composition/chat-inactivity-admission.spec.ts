import type { ClassProvider, ValueProvider } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AiRuntimeService } from "../ai/ai-runtime.service";
import { HistoryRetentionService } from "../conversations/history-retention.service";
import { PrismaService } from "../prisma/prisma.service";
import { OutboxDispatcherService } from "../queue/outbox-dispatcher.service";
import { RealtimePublisher } from "../realtime/realtime.publisher";
import { ConfigService } from "@nestjs/config";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AiRuntimeWorker } from "../ai/ai-runtime.worker";
import { HistoryRetentionWorker } from "../conversations/history-retention.worker";
import { DepartmentInactivityClosureService } from "../departments/department-inactivity-closure.service";
import { CHAT_INACTIVITY_ADMISSION, ChatInactivityModule } from "./chat-inactivity.module";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});
describe("prepared inactivity round admission", () => {
  it("rejects an unregistered module instead of starting silently without workers", async () => {
    await expect(
      NestFactory.createApplicationContext(ChatInactivityModule, {
        logger: false,
        abortOnError: false,
      }),
    ).rejects.toThrow();
  });
  it("composes prepared workers with explicit mocked dependencies and default denial", async () => {
    vi.stubEnv("TRIXUS_INACTIVITY_PROCESSOR_ENABLED", "true");
    const runtime = { runOnce: vi.fn() };
    const retention = { cleanConfigured: vi.fn().mockResolvedValue(undefined) };
    const dynamic = ChatInactivityModule.register();
    const app = await NestFactory.createApplicationContext(
      {
        ...dynamic,
        imports: [],
        providers: [
          ...(dynamic.providers ?? []).filter((p) => p !== HistoryRetentionService),
          { provide: AiRuntimeService, useValue: runtime },
          { provide: HistoryRetentionService, useValue: retention },
          { provide: PrismaService, useValue: {} },
          { provide: OutboxDispatcherService, useValue: {} },
          { provide: RealtimePublisher, useValue: {} },
          { provide: ConfigService, useValue: { get: vi.fn() } },
        ],
      },
      { logger: false, abortOnError: false },
    );
    await app.close();
    expect(runtime.runOnce).not.toHaveBeenCalled();
    expect(retention.cleanConfigured).not.toHaveBeenCalled();
  });
  it("defaults to denial and requires the explicit token for every prepared worker", () => {
    const providers = ChatInactivityModule.register().providers as Array<
      ClassProvider & ValueProvider
    >;
    expect(providers.find((p) => p.provide === CHAT_INACTIVITY_ADMISSION).useValue()).toBe(false);
    for (const token of [
      AiRuntimeWorker,
      HistoryRetentionWorker,
      DepartmentInactivityClosureService,
    ]) {
      const ctor = providers.find((p) => p.provide === token).useClass;
      const injections = Reflect.getMetadata("self:paramtypes", ctor);
      expect(
        injections.some((p: { param: unknown }) => p.param === CHAT_INACTIVITY_ADMISSION),
      ).toBe(true);
    }
  });
  it.each([false, "throw"])(
    "does not start timers or calls when admission is %s",
    async (state) => {
      vi.useFakeTimers();
      vi.stubEnv("TRIXUS_INACTIVITY_PROCESSOR_ENABLED", "true");
      const gate = () => {
        if (state === "throw") throw Error("denied");
        return false;
      };
      const runtime = { runOnce: vi.fn() };
      const retention = { cleanConfigured: vi.fn().mockResolvedValue(undefined) };
      const ai = new AiRuntimeWorker(runtime as never, gate);
      const history = new HistoryRetentionWorker(retention as never, gate);
      ai.onApplicationBootstrap();
      history.onApplicationBootstrap();
      await vi.advanceTimersByTimeAsync(600000);
      expect(runtime.runOnce).not.toHaveBeenCalled();
      expect(retention.cleanConfigured).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
      await ai.onModuleDestroy();
      await history.onModuleDestroy();
    },
  );
  it("denies later rounds while allowing an already admitted round to drain", async () => {
    vi.useFakeTimers();
    vi.stubEnv("TRIXUS_INACTIVITY_PROCESSOR_ENABLED", "true");
    let allowed = true;
    let resolve!: () => void;
    const pending = new Promise<void>((r) => {
      resolve = r;
    });
    const runtime = { runOnce: vi.fn(() => pending) };
    const ai = new AiRuntimeWorker(runtime as never, () => allowed);
    ai.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(5000);
    allowed = false;
    await vi.advanceTimersByTimeAsync(10000);
    expect(runtime.runOnce).toHaveBeenCalledOnce();
    const done = vi.fn();
    const closing = ai.onModuleDestroy().then(done);
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    resolve();
    await closing;
    expect(done).toHaveBeenCalledOnce();
  });
  it("prepared closure refuses a new round before any database query", async () => {
    const providers = ChatInactivityModule.register().providers as Array<
      ClassProvider & ValueProvider
    >;
    const ctor = providers.find((p) => p.provide === DepartmentInactivityClosureService).useClass;
    const prisma = { department: { findMany: vi.fn() } };
    const worker = new ctor(prisma, {}, {}, { get: vi.fn() }, () => false);
    expect(await worker.runOnce()).toEqual({ departments: 0, scanned: 0, closed: 0 });
    expect(prisma.department.findMany).not.toHaveBeenCalled();
  });
});
