import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { QueueProducerModule } from "../queue/queue-producer.module";
import { RealtimeProducerModule } from "../realtime/realtime-producer.module";
import { TasksService } from "../tasks/tasks.service";
import { TasksWorker } from "../tasks/tasks.worker";
import { TaskSmtpService } from "../tasks/task-smtp";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
@Module({
  imports: [PrismaModule, QueueProducerModule, RealtimeProducerModule],
  providers: [TasksService, TasksWorker, TaskSmtpService, PlanEntitlementService],
})
export class TasksProcessorModule {}
