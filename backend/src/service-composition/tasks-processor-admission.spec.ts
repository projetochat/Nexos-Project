import "reflect-metadata";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Module } from "@nestjs/common";
import { Test, type TestingModule } from "@nestjs/testing";
import { PrismaModule } from "../prisma/prisma.module";
import { QueueProducerModule } from "../queue/queue-producer.module";
import { RealtimeProducerModule } from "../realtime/realtime-producer.module";
import { TasksWorker } from "../tasks/tasks.worker";
import { TasksService } from "../tasks/tasks.service";
import { TaskSmtpService } from "../tasks/task-smtp";
import { OutboxDispatcherService } from "../queue/outbox-dispatcher.service";
import { RealtimeService } from "../realtime/realtime.service";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { admittedTasksProcessorModule } from "./tasks-processor.main";
import { TASKS_PROCESSOR_ADMISSION, TasksProcessorModule } from "./tasks-processor.module";

@Module({
  providers: [
    { provide: OutboxDispatcherService, useValue: {} },
    { provide: RealtimeService, useValue: {} },
  ],
  exports: [OutboxDispatcherService, RealtimeService],
})
class IsolatedPorts {}
let context: TestingModule | undefined;
afterEach(async () => {
  await context?.close();
  context = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
});
async function compose(gate?: () => boolean) {
  context = await Test.createTestingModule({ imports: [TasksProcessorModule.register(gate)] })
    .overrideModule(PrismaModule)
    .useModule(IsolatedPorts)
    .overrideModule(QueueProducerModule)
    .useModule(IsolatedPorts)
    .overrideModule(RealtimeProducerModule)
    .useModule(IsolatedPorts)
    .overrideProvider(TasksService)
    .useValue({ workerEnabled: () => true })
    .overrideProvider(TaskSmtpService)
    .useValue({})
    .overrideProvider(PlanEntitlementService)
    .useValue({})
    .compile();
  const worker = context.get(TasksWorker);
  const run = vi
    .spyOn(worker, "runOnce")
    .mockResolvedValue({ disabled: false, prepared: 0, delivered: 0 });
  await context.init();
  await vi.advanceTimersByTimeAsync(0);
  return { worker, run };
}
describe("prepared tasks admission before lifecycle", () => {
  it("passes a live callback through the entry module before lifecycle hooks", () => {
    let allowed = true;
    const wrapper = admittedTasksProcessorModule(() => allowed);
    const [registered] = Reflect.getMetadata("imports", wrapper) as Array<
      ReturnType<typeof TasksProcessorModule.register>
    >;
    const provider = registered.providers?.find(
      (entry) =>
        typeof entry === "object" &&
        "provide" in entry &&
        entry.provide === TASKS_PROCESSOR_ADMISSION,
    ) as { useValue: () => boolean };
    expect(provider.useValue()).toBe(true);
    allowed = false;
    expect(provider.useValue()).toBe(false);
  });
  it.each([
    undefined,
    () => false,
    () => {
      throw Error("synthetic failure");
    },
  ])("blocks bootstrap without positive admission", async (gate) => {
    vi.useFakeTimers();
    const { run } = await compose(gate);
    await vi.advanceTimersByTimeAsync(60000);
    expect(run).not.toHaveBeenCalled();
  });
  it("injects the live callback before the immediate round and stops later rounds", async () => {
    vi.useFakeTimers();
    let allowed = true;
    const { run } = await compose(() => allowed);
    expect(run).toHaveBeenCalledOnce();
    allowed = false;
    await vi.advanceTimersByTimeAsync(60000);
    expect(run).toHaveBeenCalledOnce();
  });
  it("rejects raw module composition without its required token", async () => {
    await expect(
      Test.createTestingModule({ imports: [TasksProcessorModule] }).compile(),
    ).rejects.toThrow();
  });
});
