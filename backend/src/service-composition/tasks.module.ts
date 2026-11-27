import { OperationsController } from "../operations/operations.controller";
import { OperationsService } from "../operations/operations.service";
import { OperationsMetricsService } from "../operations/operations-metrics.service";
import { AutomationsController } from "../automations/automations.controller";
import { NotificationsController } from "../notifications/notifications.controller";
import { LivenessModule } from "../health/liveness.module";
import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { AccessValidationModule } from "../auth/access-validation.module";
import { RealtimeProducerModule } from "../realtime/realtime-producer.module";
import { TasksController } from "../tasks/tasks.controller";
import { TasksService } from "../tasks/tasks.service";
import { TaskSmtpService } from "../tasks/task-smtp";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { SchedulesController } from "../schedules/schedules.controller";
// Existing HTTP contracts only. No recurrence worker or schedule poller is registered.
@Module({
  imports: [LivenessModule, PrismaModule, AccessValidationModule, RealtimeProducerModule],
  controllers: [
    TasksController,
    SchedulesController,
    OperationsController,
    AutomationsController,
    NotificationsController,
  ],
  providers: [
    TasksService,
    TaskSmtpService,
    PlanEntitlementService,
    OperationsService,
    OperationsMetricsService,
  ],
})
export class TasksApiModule {}
