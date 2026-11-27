import { TicketFileReconciliationProcessor } from "../tickets/ticket-file-reconciliation.processor";
import { AttachmentSecurityScanner } from "../tickets/attachment-security-scanner";
import { TicketAttachmentRescanProcessor } from "../tickets/ticket-attachment-rescan.processor";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { LivenessModule } from "../health/liveness.module";
import { EmailModule } from "../email/email.module";
import { StorageModule } from "../tickets/storage/storage.module";
import { TicketPortalEmailOutbox } from "../tickets/ticket-portal-email.outbox";
import { TicketEventOutbox } from "../tickets/ticket-event.outbox";
import { TicketAttachmentCleanupProcessor } from "../tickets/ticket-attachment-cleanup.processor";
import { TicketProcessorsService } from "../tickets/ticket-processors.service";
/** No login routes, business HTTP controllers, gateway, migrations or implicit Chat consumers. */
@Module({
  imports: [PrismaModule, LivenessModule, EmailModule, StorageModule],
  providers: [
    TicketFileReconciliationProcessor,
    AttachmentSecurityScanner,
    TicketAttachmentRescanProcessor,
    PlanEntitlementService,
    TicketPortalEmailOutbox,
    TicketEventOutbox,
    TicketAttachmentCleanupProcessor,
    TicketProcessorsService,
  ],
})
export class TicketsProcessorModule {}
