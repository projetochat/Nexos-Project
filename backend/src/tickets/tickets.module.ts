import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PrismaModule } from "../prisma/prisma.module";
import { PlatformModule } from "../platform/platform.module";
import { RealtimeModule } from "../realtime/realtime.module";
import { AttachmentSecurityScanner } from "./attachment-security-scanner";
import { StorageModule } from "./storage/storage.module";
import { TicketsController } from "./tickets.controller";
import { TicketsService } from "./tickets.service";
import { TicketAttachmentCleanupProcessor } from "./ticket-attachment-cleanup.processor";
import { TicketAttachmentCleanupService } from "./ticket-attachment-cleanup.service";
import { EmailModule } from "../email/email.module";
import { MessagingModule } from "../messaging/messaging.module";

@Module({
  imports: [
    AuthModule,
    PrismaModule,
    RealtimeModule,
    StorageModule,
    PlatformModule,
    EmailModule,
    MessagingModule,
  ],
  controllers: [TicketsController],
  providers: [
    TicketsService,
    AttachmentSecurityScanner,
    TicketAttachmentCleanupService,
    { provide: TicketAttachmentCleanupProcessor, useExisting: TicketAttachmentCleanupService },
  ],
  exports: [TicketsService],
})
export class TicketsModule {}
