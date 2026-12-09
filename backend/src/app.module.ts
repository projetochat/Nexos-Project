import { TasksModule } from "./tasks/tasks.module";
import { LoginMetricsModule } from "./login-metrics/login-metrics.module";
import { SchedulesModule } from "./schedules/schedules.module";
import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { AuthModule } from "./auth/auth.module";
import { AutomationsModule } from "./automations/automations.module";
import { CampaignsModule } from "./campaigns/campaigns.module";
import { ConversationsModule } from "./conversations/conversations.module";
import { CrmModule } from "./crm/crm.module";
import { DepartmentsModule } from "./departments/departments.module";
import { HealthModule } from "./health/health.module";
import { LeadsModule } from "./leads/leads.module";
import { LocationsModule } from "./locations/locations.module";
import { MessagingModule } from "./messaging/messaging.module";
import { NotificationsModule } from "./notifications/notifications.module";
import { OnboardingModule } from "./onboarding/onboarding.module";
import { OperationsModule } from "./operations/operations.module";
import { PlatformModule } from "./platform/platform.module";
import { PrismaModule } from "./prisma/prisma.module";
import { QuickRepliesModule } from "./quick-replies/quick-replies.module";
import { QueueModule } from "./queue/queue.module";
import { RealtimeModule } from "./realtime/realtime.module";
import { RolesModule } from "./roles/roles.module";
import { TicketsModule } from "./tickets/tickets.module";
import { UsersModule } from "./users/users.module";
import { validateEnvironment } from "./config/environment";
import { AiModule } from "./ai/ai.module";
import { TelemetryModule } from "./telemetry/telemetry.module";
import { SubscriptionsModule } from "./subscriptions/subscriptions.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      envFilePath: [".env", "../.env"],
      isGlobal: true,
      validate: validateEnvironment,
    }),
    PrismaModule,
    SubscriptionsModule,
    LoginMetricsModule,
    AuthModule,
    UsersModule,
    DepartmentsModule,
    RolesModule,
    CrmModule,
    LeadsModule,
    LocationsModule,
    NotificationsModule,
    OnboardingModule,
    AutomationsModule,
    OperationsModule,
    QuickRepliesModule,
    QueueModule,
    RealtimeModule,
    MessagingModule,
    PlatformModule,
    ConversationsModule,
    TicketsModule,
    CampaignsModule,
    HealthModule,
    SchedulesModule,
    TasksModule,
    AiModule,
    TelemetryModule,
  ],
})
export class AppModule {}
