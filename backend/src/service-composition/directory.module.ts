import { directoryCommandBoundary } from "../directory/directory-command-boundary";
import { ContactManagementController } from "../crm/contact-management.controller";
import { ContactManagementService } from "../crm/contact-management.service";
import { DirectoryTagsController } from "../crm/directory-tags.controller";
import { DirectoryTagsService } from "../crm/directory-tags.service";
import { DirectoryDepartmentsController } from "../departments/directory-departments.controller";
import { DirectoryDepartmentsService } from "../departments/directory-departments.service";
import { DirectoryRemoteBridge } from "../directory/directory-remote-bridge";
import { ChatSystemMessageParticipant } from "../conversations/chat-system-message.participant";
import {
  ConversationPurgeService,
  DEFER_PURGE_MEDIA_CLEANUP,
} from "../conversations/conversation-purge.service";
import { MessagingMediaStorageService } from "../messaging/media/messaging-media-storage.service";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { PrismaService } from "../prisma/prisma.service";
import { LocationsController } from "../locations/locations.controller";
import { ContactCatalogController } from "../crm/contact-catalog.controller";
import { ContactCatalogService } from "../crm/contact-catalog.service";
import { ContactReadController } from "../crm/contact-read.controller";
import { ContactReadService } from "../crm/contact-read.service";
import { Module } from "@nestjs/common";
import { AccessValidationModule } from "../auth/access-validation.module";
import { PrismaModule } from "../prisma/prisma.module";
import { LivenessModule } from "../health/liveness.module";
import { CustomerRegistryController } from "../crm/customer-registry.controller";
import { CustomerRegistryService } from "../crm/customer-registry.service";
import { LocationsService } from "../locations/locations.service";

/** Shared cadastres with explicit transactional participants; imports no Chat, gateway, login routes or workers. */
@Module({
  imports: [AccessValidationModule, PrismaModule, LivenessModule],
  controllers: [
    CustomerRegistryController,
    ContactCatalogController,
    ContactReadController,
    ContactManagementController,
    DirectoryTagsController,
    DirectoryDepartmentsController,
    LocationsController,
  ],
  providers: [
    CustomerRegistryService,
    LocationsService,
    ContactCatalogService,
    ContactReadService,
    { provide: DEFER_PURGE_MEDIA_CLEANUP, useValue: true },
    DirectoryRemoteBridge,
    ChatSystemMessageParticipant,
    ConversationPurgeService,
    MessagingMediaStorageService,
    PlanEntitlementService,
    {
      provide: ContactManagementService,
      useFactory: (
        p: PrismaService,
        b: DirectoryRemoteBridge,
        e: PlanEntitlementService,
        purge: ConversationPurgeService,
        l: LocationsService,
      ) =>
        directoryCommandBoundary(
          p,
          b,
          ["createContact", "updateContact", "updateContactCustomer", "updateRoutingConfiguration"],
          (db, events) => new ContactManagementService(db, events, e, b, b, purge, l),
        ),
      inject: [
        PrismaService,
        DirectoryRemoteBridge,
        PlanEntitlementService,
        ConversationPurgeService,
        LocationsService,
      ],
    },
    {
      provide: DirectoryTagsService,
      useFactory: (p: PrismaService, b: DirectoryRemoteBridge) =>
        directoryCommandBoundary(
          p,
          b,
          ["assign", "remove"],
          (db, events) => new DirectoryTagsService(db, events),
        ),
      inject: [PrismaService, DirectoryRemoteBridge],
    },
    {
      provide: DirectoryDepartmentsService,
      useFactory: (
        p: PrismaService,
        e: PlanEntitlementService,
        m: ChatSystemMessageParticipant,
        b: DirectoryRemoteBridge,
      ) =>
        directoryCommandBoundary(
          p,
          b,
          ["deactivateWithMigration", "update"],
          (db, events) => new DirectoryDepartmentsService(db, e, m, events),
        ),
      inject: [
        PrismaService,
        PlanEntitlementService,
        ChatSystemMessageParticipant,
        DirectoryRemoteBridge,
      ],
    },
  ],
})
export class DirectoryModule {}
