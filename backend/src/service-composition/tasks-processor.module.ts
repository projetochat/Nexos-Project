import { DynamicModule, Inject, Injectable, Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { QueueProducerModule } from "../queue/queue-producer.module";
import { RealtimeProducerModule } from "../realtime/realtime-producer.module";
import { TasksService } from "../tasks/tasks.service";
import { TasksWorker } from "../tasks/tasks.worker";
import { TaskSmtpService } from "../tasks/task-smtp";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { OutboxDispatcherService } from "../queue/outbox-dispatcher.service";
import { RealtimeService } from "../realtime/realtime.service";

export const TASKS_PROCESSOR_ADMISSION = Symbol("TASKS_PROCESSOR_ADMISSION");
type Admission = () => boolean;
@Injectable()
class PreparedTasksWorker extends TasksWorker {
  constructor(
    @Inject(TasksService) tasks: TasksService,
    @Inject(OutboxDispatcherService) outbox: OutboxDispatcherService,
    @Inject(RealtimeService) realtime: RealtimeService,
    @Inject(TASKS_PROCESSOR_ADMISSION) admission: Admission,
  ) {
    super(tasks, outbox, realtime, admission);
  }
}
@Module({})
export class TasksProcessorModule {
  constructor(@Inject(TASKS_PROCESSOR_ADMISSION) _admission: Admission) {}
  static register(admission: Admission = () => false): DynamicModule {
    return {
      module: TasksProcessorModule,
      imports: [PrismaModule, QueueProducerModule, RealtimeProducerModule],
      providers: [
        { provide: TASKS_PROCESSOR_ADMISSION, useValue: admission },
        TasksService,
        { provide: TasksWorker, useClass: PreparedTasksWorker },
        TaskSmtpService,
        PlanEntitlementService,
      ],
    };
  }
}
