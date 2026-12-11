import { TicketFileReconciliationProcessor } from "../tickets/ticket-file-reconciliation.processor";
import { AttachmentSecurityScanner } from "../tickets/attachment-security-scanner";
import { TicketAttachmentRescanProcessor } from "../tickets/ticket-attachment-rescan.processor";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { DynamicModule, Inject, Injectable, Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { LivenessModule } from "../health/liveness.module";
import { EmailModule } from "../email/email.module";
import { StorageModule } from "../tickets/storage/storage.module";
import { TicketPortalEmailOutbox } from "../tickets/ticket-portal-email.outbox";
import { TicketEventOutbox } from "../tickets/ticket-event.outbox";
import { TicketAttachmentCleanupProcessor } from "../tickets/ticket-attachment-cleanup.processor";
import { TicketProcessorsService } from "../tickets/ticket-processors.service";
export const TICKETS_PROCESSOR_ADMISSION = Symbol("TICKETS_PROCESSOR_ADMISSION");
type Admission = () => boolean;
@Injectable()
class PreparedWorker extends TicketProcessorsService {
  constructor(
    @Inject(TicketPortalEmailOutbox) email: TicketPortalEmailOutbox,
    @Inject(TicketEventOutbox) events: TicketEventOutbox,
    @Inject(TicketAttachmentCleanupProcessor) cleanup: TicketAttachmentCleanupProcessor,
    @Inject(TicketAttachmentRescanProcessor) scans: TicketAttachmentRescanProcessor,
    @Inject(TicketFileReconciliationProcessor) files: TicketFileReconciliationProcessor,
    @Inject(TICKETS_PROCESSOR_ADMISSION) admission: Admission,
  ) {
    super(email, events, cleanup, scans, files, admission);
  }
}
/** No login routes, business HTTP controllers, gateway, migrations or implicit Chat consumers. */
@Module({})
export class TicketsProcessorModule {
  constructor(@Inject(TICKETS_PROCESSOR_ADMISSION) _admission: Admission) {}
  static register(admission: Admission = () => false): DynamicModule {
    return {
      module: TicketsProcessorModule,
      imports: [PrismaModule, LivenessModule, EmailModule, StorageModule],
      providers: [
        { provide: TICKETS_PROCESSOR_ADMISSION, useValue: admission },
        TicketFileReconciliationProcessor,
        AttachmentSecurityScanner,
        TicketAttachmentRescanProcessor,
        PlanEntitlementService,
        TicketPortalEmailOutbox,
        TicketEventOutbox,
        TicketAttachmentCleanupProcessor,
        { provide: TicketProcessorsService, useClass: PreparedWorker },
      ],
    };
  }
}
