import { TicketEventOutbox } from "../tickets/ticket-event.outbox";
import { TicketPortalEmailOutbox } from "../tickets/ticket-portal-email.outbox";
import { TicketsReadinessRegistration } from "../tickets/tickets-readiness.registration";
import { Module } from "@nestjs/common";
import { AccessValidationModule } from "../auth/access-validation.module";
import { PrismaModule } from "../prisma/prisma.module";
import { LivenessModule } from "../health/liveness.module";
import { RealtimeProducerModule } from "../realtime/realtime-producer.module";
import { StorageModule } from "../tickets/storage/storage.module";
import { EmailModule } from "../email/email.module";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { TenantFeatureGuard } from "../platform/tenant-feature.guard";
import { AttachmentSecurityScanner } from "../tickets/attachment-security-scanner";
import { MessagingMediaStorageService } from "../messaging/media/messaging-media-storage.service";
import { TicketAttachmentCleanupProcessor } from "../tickets/ticket-attachment-cleanup.processor";
import { TicketsController } from "../tickets/tickets.controller";
import { TicketsService } from "../tickets/tickets.service";

/** API composition: real publishers and storage, no background consumer ownership. */
@Module({
  imports: [
    AccessValidationModule,
    PrismaModule,
    LivenessModule,
    RealtimeProducerModule,
    StorageModule,
    EmailModule,
  ],
  controllers: [TicketsController],
  providers: [
    TicketsReadinessRegistration,
    TicketsService,
    TicketPortalEmailOutbox,
    TicketEventOutbox,
    PlanEntitlementService,
    TenantFeatureGuard,
    AttachmentSecurityScanner,
    MessagingMediaStorageService,
    TicketAttachmentCleanupProcessor,
  ],
})
export class TicketsApiModule {}
