import { chatMessageVisibilityWhere } from "./chat-message-visibility";
import { retakeAi } from "../ai/ai-control";
import { foldedSearchWhere } from "../common/search-where";
import { departmentForConnectionAccess } from "../auth/connection-access";
import { BotFlowRuntime } from "../bot-flows/bot-flow-runtime.service";
import { Optional } from "@nestjs/common";
import {
  readConversationRoutingState,
  assertRoutingAssignmentAccess,
  recordManualRoutingAssignment,
} from "./conversation-routing-access";
import { readChatContactFilterCatalog } from "../crm/chat-contact-filter-catalog.participant";
import {
  chatContactFiltersWhere,
  readChatFilterConfiguration,
  saveChatFilterConfiguration,
  UpdateChatFilterConfigurationDto,
} from "./chat-filter-configuration";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { linkConversationContactConnection } from "../directory/conversation-contact.participant";
import { assertProductConnectionUse } from "../platform/product-connection-license.service";
import {
  connectionIdAccess,
  conversationChatScopeAccess,
  departmentIdAccess,
  roleChatDepartmentIds,
  roleChatScopes,
  roleConnectionIds,
} from "../auth/connection-access";
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import type { AuthenticatedUser } from "../auth/auth.types";
import {
  canReadContactAdditionalFields,
  projectContactAdditionalFields,
} from "../auth/contact-additional-fields-access";
import { CurrentUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RequireAnyPermission, RequirePermissions } from "../auth/permissions.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";
import {
  ConversationStatus,
  ConversationType,
  LeadStatus,
  MembershipStatus,
  MessagingConnectionStatus,
  MessagingProviderType,
  MessageDirection,
  MessageType,
  Prisma,
  ProtocolModule,
} from "../generated/prisma";
import { nextProtocol } from "../common/protocol-numbering";
import { PrismaService } from "../prisma/prisma.service";
import { lockActiveDepartmentForConversation } from "../departments/department-conversation-lock";
import { RealtimePublisher } from "../realtime/realtime.publisher";
import { ContactProfilePictureSyncService } from "../messaging/contact-profile-picture-sync.service";
import { AssignConversationDto } from "./dto/assign-conversation.dto";
import { CreateConversationDto } from "./dto/create-conversation.dto";
import { ListConversationsQueryDto } from "./dto/list-conversations-query.dto";
import { TransferDepartmentDto } from "./dto/transfer-department.dto";
import { UpdateConversationStatusDto } from "./dto/update-conversation-status.dto";
import { MessagesService } from "./messages.service";
import { conversationQueueScope } from "./conversation-queue-scope";
import { conversationVisibilityWhere } from "./conversation-visibility";
import { BulkCloseConversationsDto } from "./dto/bulk-close-conversations.dto";
import {
  BulkConversationSelectionDto,
  BulkStartConversationsDto,
  BulkTransferConversationsDto,
} from "./dto/bulk-conversations.dto";
import { ConfirmDeletionDto } from "../common/deletion-impact";
import { ConversationPurgeService } from "./conversation-purge.service";
import { pendingLeadVisibilityWhere } from "../leads/lead-visibility";

const BULK_CLOSE_WRITE_BATCH_SIZE = 500;
const ACTIVE_CONVERSATION_STATUSES: ConversationStatus[] = [
  ConversationStatus.ABERTA,
  ConversationStatus.EM_ANDAMENTO,
  ConversationStatus.AGUARDANDO,
];

// Keep this projection within Chat's customer read boundary; do not select unrelated CRM flags.
const conversationCustomerSelect = {
  id: true,
  tenantId: true,
  name: true,
  email: true,
  phone: true,
  notes: true,
  responsibleContactName: true,
  color: true,
  archivedAt: true,
} satisfies Prisma.CustomerSelect;

const conversationInclude = {
  contact: {
    include: {
      customer: { select: conversationCustomerSelect },
      contactProfile: {
        select: { id: true, tenantId: true, name: true, color: true, archivedAt: true },
      },
      customerDepartment: {
        select: { id: true, tenantId: true, name: true, active: true, archivedAt: true },
      },
      contactDepartment: {
        select: { id: true, tenantId: true, name: true, color: true, archivedAt: true },
      },
      tags: { include: { tag: true }, where: { tag: { archivedAt: null } } },
      customFieldValues: {
        where: { field: { archivedAt: null } },
        include: { field: true },
      },
    },
  },
  connection: true,
  department: true,
  assignedMembership: {
    include: {
      user: { select: { id: true, email: true } },
      role: { select: { key: true } },
      departments: { select: { departmentId: true } },
    },
  },
  lead: true,
  messages: {
    orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }],
    take: 1,
    select: { type: true, mediaDurationMs: true },
  },
} satisfies Prisma.ConversationInclude;

function conversationIncludeFor(current: AuthenticatedUser) {
  if (!canReadContactAdditionalFields(current)) return conversationInclude;
  return {
    ...conversationInclude,
    contact: {
      ...conversationInclude.contact,
      include: {
        ...conversationInclude.contact.include,
        customer: {
          where: { tenantId: current.tenantId, archivedAt: null },
          select: conversationCustomerSelect,
        },
      },
    },
  };
}
type ConversationWithRelations = Prisma.ConversationGetPayload<{
  include: typeof conversationInclude;
}>;

@Controller("conversations")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ConversationsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(MessagesService) private readonly messages: MessagesService,
    @Inject(RealtimePublisher) private readonly realtime: RealtimePublisher,
    @Inject(ContactProfilePictureSyncService)
    private readonly profilePictures: ContactProfilePictureSyncService,
    @Inject(ConversationPurgeService) private readonly conversationPurge: ConversationPurgeService,
    @Inject(PlanEntitlementService) private readonly entitlements: PlanEntitlementService,
    @Optional() @Inject(BotFlowRuntime) private readonly botFlows?: BotFlowRuntime,
  ) {}

  @Get()
  @RequirePermissions("conversations.read")
  async list(@Query() query: ListConversationsQueryDto, @CurrentUser() current: AuthenticatedUser) {
    const { page, pageSize, skip } = pagination(query);
    const where = await this.buildWhere(current, query);
    const countBase = await this.buildWhere(current, query, { omitTab: true });
    const direction = query.direction ?? "desc";
    const sort = query.sort ?? "lastMessageAt";

    const pins = await this.prisma.$queryRaw<Array<{ conversation_id: string }>>(
      Prisma.sql`SELECT conversation_id FROM trixus_chat_workspace.pins WHERE tenant_id=${current.tenantId} AND membership_id=${current.membershipId} AND active=true ORDER BY pinned_at DESC,conversation_id LIMIT 5`,
    );
    const pinnedIds = pins.map((item) => item.conversation_id);
    const visiblePinned = pinnedIds.length
      ? await this.prisma.conversation.findMany({
          where: { AND: [where, { id: { in: pinnedIds } }] },
          include: conversationIncludeFor(current),
        })
      : [];
    visiblePinned.sort((a, b) => pinnedIds.indexOf(a.id) - pinnedIds.indexOf(b.id));
    const pinnedPage = visiblePinned.slice(skip, skip + pageSize);
    const [otherItems, total, counts] = await Promise.all([
      pinnedPage.length < pageSize
        ? this.prisma.conversation.findMany({
            where: { AND: [where, { id: { notIn: pinnedIds } }] },
            skip: Math.max(0, skip - visiblePinned.length),
            take: pageSize - pinnedPage.length,
            orderBy: orderBy(sort, direction),
            include: conversationIncludeFor(current),
          })
        : Promise.resolve([]),
      this.prisma.conversation.count({ where }),
      this.countTabs(countBase, current),
    ]);
    const items = [...pinnedPage, ...otherItems];
    const pendingScheduledConversationIds = await this.pendingScheduledConversationIds(
      items.map((conversation) => conversation.id),
      current.tenantId,
    );

    await this.populateCustomerAdditionalFields(items, current);
    const enrichment = {
      tenantId: current.tenantId,
      contacts: items.flatMap((conversation) =>
        conversation.contact
          ? [{ ...conversation.contact, remoteJid: conversation.externalChatId }]
          : [],
      ),
    };
    this.profilePictures.enqueueMissing(enrichment);
    this.profilePictures.enqueuePlaceholderNames(enrichment);

    return {
      ...paginated(
        items.map((conversation) => ({
          ...this.serialize(conversation, current),
          hasPendingScheduledMessage: pendingScheduledConversationIds.has(conversation.id),
          isPinned: pinnedIds.includes(conversation.id),
        })),
        total,
        page,
        pageSize,
      ),
      counts,
    };
  }

  @Post(":id/pin")
  @RequirePermissions("conversations.read")
  async pin(
    @Param("id") id: string,
    @Body() input: { pinned: boolean },
    @CurrentUser() current: AuthenticatedUser,
  ) {
    if (typeof input?.pinned !== "boolean" || Object.keys(input).some((key) => key !== "pinned"))
      throw new BadRequestException("Informe a opção de fixação.");
    const visibility = await this.visibilityWhere(current);
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${"pins:" + current.tenantId + ":" + current.membershipId},0))::text AS locked`,
      );
      const actor = await tx.tenantMembership.findFirst({
        where: {
          id: current.membershipId,
          tenantId: current.tenantId,
          userId: current.userId,
          status: "ACTIVE",
          user: { status: "ACTIVE" },
          role: { active: true },
        },
      });
      if (!actor) throw new ForbiddenException("Vínculo indisponível.");
      const conversation = await tx.conversation.findFirst({
        where: {
          AND: [
            { id, tenantId: current.tenantId, archivedAt: null },
            visibility,
            pendingLeadVisibilityWhere(current),
          ],
        },
        select: { id: true },
      });
      if (!conversation) throw new NotFoundException("Conversa indisponível.");
      if (input.pinned) {
        await tx.$executeRaw(
          Prisma.sql`UPDATE trixus_chat_workspace.pins p SET active=false WHERE p.tenant_id=${current.tenantId} AND p.membership_id=${current.membershipId} AND p.active=true AND EXISTS(SELECT 1 FROM public.conversations c WHERE c."tenantId"=p.tenant_id AND c.id=p.conversation_id AND c.status='FECHADA')`,
        );
        const existing = await tx.$queryRaw<Array<{ conversation_id: string }>>(
          Prisma.sql`SELECT conversation_id FROM trixus_chat_workspace.pins WHERE tenant_id=${current.tenantId} AND membership_id=${current.membershipId} AND active=true`,
        );
        if (!existing.some((item) => item.conversation_id === id) && existing.length >= 5)
          throw new BadRequestException("Você pode fixar no máximo 5 conversas.");
        await tx.$executeRaw(
          Prisma.sql`INSERT INTO trixus_chat_workspace.pins(tenant_id,membership_id,conversation_id) VALUES(${current.tenantId},${current.membershipId},${id}) ON CONFLICT(tenant_id,membership_id,conversation_id) DO UPDATE SET active=true,pinned_at=CURRENT_TIMESTAMP`,
        );
      } else {
        await tx.$executeRaw(
          Prisma.sql`UPDATE trixus_chat_workspace.pins SET active=false WHERE tenant_id=${current.tenantId} AND membership_id=${current.membershipId} AND conversation_id=${id}`,
        );
      }
    });
    return { pinned: input.pinned };
  }

  @Get("unread-total")
  @RequirePermissions("conversations.read")
  async unreadTotal(@CurrentUser() current: AuthenticatedUser) {
    const visibility = await this.visibilityWhere(current);
    const result = await this.prisma.conversation.aggregate({
      where: {
        AND: [
          { tenantId: current.tenantId, archivedAt: null },
          visibility,
          pendingLeadVisibilityWhere(current),
          { status: { not: ConversationStatus.FECHADA }, unreadCount: { gt: 0 } },
        ],
      },
      _sum: { unreadCount: true },
    });
    return { unreadCount: result._sum.unreadCount ?? 0 };
  }

  // Shared Contacts preferences remain readable without licensing the Chat module.
  @Get("contact-list-filter-configuration")
  @RequirePermissions("contacts.read")
  async contactsFilterConfiguration(@CurrentUser() current: AuthenticatedUser) {
    const settings = await readChatFilterConfiguration(this.prisma, current);
    const instanceCount = await this.prisma.messagingConnection.count({
      where: { tenantId: current.tenantId, archivedAt: null },
    });
    return {
      ...settings,
      defaults: { ...settings.defaults, instances: instanceCount > 1, contactFields: ["tags"] },
    };
  }

  @Get("contact-list-filter-catalog")
  @RequirePermissions("contacts.read")
  async contactsFilterCatalog(@CurrentUser() current: AuthenticatedUser) {
    await readChatFilterConfiguration(this.prisma, current);
    return readChatContactFilterCatalog(this.prisma, current);
  }

  @Get("filter-configuration")
  @RequireAnyPermission("conversations.read", "history.read", "chat.configure")
  async filterConfiguration(@CurrentUser() current: AuthenticatedUser) {
    await this.entitlements.assertFeature(current.tenantId, "chat");
    return readChatFilterConfiguration(this.prisma, current);
  }

  @Get("contact-filter-catalog")
  @RequireAnyPermission("conversations.read", "history.read", "chat.configure")
  async contactFilterCatalog(@CurrentUser() current: AuthenticatedUser) {
    await this.entitlements.assertFeature(current.tenantId, "chat");
    await readChatFilterConfiguration(this.prisma, current);
    return readChatContactFilterCatalog(this.prisma, current);
  }

  @Patch("filter-configuration")
  @RequirePermissions("chat.configure")
  async updateFilterConfiguration(
    @Body() dto: UpdateChatFilterConfigurationDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    await this.entitlements.assertFeature(current.tenantId, "chat");
    return saveChatFilterConfiguration(this.prisma, current, dto);
  }

  @Get(":id")
  @RequirePermissions("conversations.read")
  async detail(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    const conversation = await this.findVisibleConversation(id, current);
    const enrichment = {
      tenantId: current.tenantId,
      contacts: conversation.contact
        ? [{ ...conversation.contact, remoteJid: conversation.externalChatId }]
        : [],
    };
    this.profilePictures.enqueueMissing(enrichment);
    this.profilePictures.enqueuePlaceholderNames(enrichment);
    await this.populateCustomerAdditionalFields([conversation], current);
    const pins = await this.prisma.$queryRaw<Array<{ conversation_id: string }>>(
      Prisma.sql`SELECT conversation_id FROM trixus_chat_workspace.pins WHERE tenant_id=${current.tenantId} AND membership_id=${current.membershipId} AND conversation_id=${id} AND active=true`,
    );
    return { ...this.serialize(conversation, current), isPinned: pins.length > 0 };
  }

  @Get(":id/routing")
  @RequirePermissions("conversations.read")
  async routingDetails(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    await this.findVisibleConversation(id, current);
    const state = await readConversationRoutingState(this.prisma, current.tenantId, id);
    if (!state?.preferredMembershipId) return null;
    const ids = [state.preferredMembershipId, state.substituteMembershipId].filter(
      (value): value is string => Boolean(value),
    );
    const members = await this.prisma.tenantMembership.findMany({
      where: { tenantId: current.tenantId, id: { in: ids } },
      select: { id: true, presentationName: true, user: { select: { email: true } } },
    });
    const memberName = (membershipId: string | null) =>
      members.find((member) => member.id === membershipId)?.presentationName ||
      members.find((member) => member.id === membershipId)?.user.email ||
      null;
    return {
      reason: state.reason,
      preferredMembershipId: state.preferredMembershipId,
      preferredName: memberName(state.preferredMembershipId),
      substituteMembershipId: state.substituteMembershipId,
      substituteName: memberName(state.substituteMembershipId),
      preservePreferredSignature: state.preservePreferredSignature,
      coverageEndsAt: state.coverageEndsAt,
    };
  }

  @Get(":id/deletion-impact")
  @RequirePermissions("history.read")
  async deletionImpact(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    await this.findVisibleConversation(id, current);
    return this.conversationPurge.conversationImpact(id, current.tenantId);
  }

  @Delete(":id")
  @RequirePermissions("history.read")
  async remove(
    @Param("id") id: string,
    @Body() dto: ConfirmDeletionDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    await this.findVisibleConversation(id, current);
    return this.conversationPurge.purgeConversation(id, dto.snapshotToken, current.tenantId);
  }

  @Post()
  @RequirePermissions("messages.send")
  async create(@Body() dto: CreateConversationDto, @CurrentUser() current: AuthenticatedUser) {
    const assignToSelf = dto.assignToSelf ?? false;
    const status = assignToSelf ? ConversationStatus.EM_ANDAMENTO : ConversationStatus.ABERTA;
    const now = new Date();
    const reuseVisibility = dto.reuseExistingOpen ? await this.visibilityWhere(current) : undefined;

    const result = await this.prisma.$transaction(async (tx) => {
      if (assignToSelf)
        await tx.$queryRaw(
          Prisma.sql`SELECT id FROM tenants WHERE id=${current.tenantId} FOR SHARE`,
        );
      const sourceGroup = dto.sourceGroupConversationId
        ? await tx.conversation.findFirst({
            where: {
              AND: [conversationChatScopeAccess(current)],
              id: dto.sourceGroupConversationId,
              tenantId: current.tenantId,
              conversationType: ConversationType.GROUP,
              archivedAt: null,
            },
            include: { participants: true },
          })
        : null;
      if (dto.sourceGroupConversationId && !sourceGroup) {
        throw new BadRequestException("Grupo não encontrado para iniciar a conversa.");
      }
      // Serializa tentativas para o mesmo contato sem exigir migração ou confiar no frontend.
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM "contacts" WHERE id = ${dto.contactId} AND "tenantId" = ${current.tenantId} FOR UPDATE`,
      );
      const contact = await tx.contact.findFirst({
        where: { id: dto.contactId, tenantId: current.tenantId, archivedAt: null },
      });
      if (!contact) throw new BadRequestException("Contato inexistente para este tenant.");
      if (contact.active === false) {
        throw new BadRequestException({
          statusCode: 400,
          code: "CONTACT_INACTIVE",
          message: "O contato está inativo. Reative-o para iniciar uma conversa.",
        });
      }

      const connection = await this.resolveConversationConnection(
        dto.connectionId,
        current,
        contact,
        tx,
      );
      if (assignToSelf && !connection) {
        throw new BadRequestException(
          "Nenhuma instância WhatsApp conectada para iniciar a conversa.",
        );
      }
      const departmentId = connection
        ? await this.resolveDepartmentId(
            dto.departmentId ?? sourceGroup?.departmentId,
            current,
            connection.id,
            tx,
          )
        : null;
      if (connection && !contact.instanceIds.includes(connection.id)) {
        await linkConversationContactConnection(tx, current.tenantId, contact, connection.id);
      }

      let existing = await tx.conversation.findFirst({
        where: {
          tenantId: current.tenantId,
          contactId: contact.id,
          ...(dto.reuseExistingOpen ? {} : { departmentId }),
          ...(connection ? { connectionId: connection.id } : {}),
          ...(reuseVisibility ? { AND: [reuseVisibility] } : {}),
          archivedAt: null,
          closedAt: null,
          status: { in: ACTIVE_CONVERSATION_STATUSES },
        },
        orderBy: { updatedAt: "desc" },
        include: conversationIncludeFor(current),
      });
      if (existing && assignToSelf && !dto.reuseExistingOpen) {
        const existingId = existing.id;
        await tx.$queryRaw(
          Prisma.sql`SELECT id FROM conversations WHERE "tenantId"=${current.tenantId} AND id=${existingId} FOR UPDATE`,
        );
        existing = await tx.conversation.findFirst({
          where: { tenantId: current.tenantId, id: existingId, archivedAt: null },
          include: conversationIncludeFor(current),
        });
      }
      if (
        existing &&
        !existing.closedAt &&
        ACTIVE_CONVERSATION_STATUSES.includes(existing.status)
      ) {
        // The new-conversation flow already resolved the target instance. If an
        // open conversation appeared after its preflight, reuse it without
        // changing its department, queue or attendant.
        if (dto.reuseExistingOpen) {
          return { conversation: existing, created: false, updated: false };
        }
        if (!assignToSelf) return { conversation: existing, created: false, updated: false };
        const shouldAssign =
          existing.assignedMembershipId !== current.membershipId ||
          existing.status !== ConversationStatus.EM_ANDAMENTO ||
          !existing.protocol;
        if (!shouldAssign) return { conversation: existing, created: false, updated: false };
        const routingAccess = await assertRoutingAssignmentAccess(
          tx,
          existing,
          current.membershipId,
          current,
        );
        await this.assertAssignableMembership(
          tx,
          current.membershipId,
          current.tenantId,
          existing.connectionId,
          existing.departmentId,
        );
        await retakeAi(tx, current.tenantId, existing.id, current.membershipId);
        const updated = await tx.conversation.update({
          where: { tenantId_id: { tenantId: current.tenantId, id: existing.id } },
          data: {
            departmentId,
            assignedMembershipId: current.membershipId,
            status: ConversationStatus.EM_ANDAMENTO,
            protocol: existing.protocol ?? (await this.nextProtocol(tx, current.tenantId)),
            lastMessageAt: existing.lastMessageAt ?? now,
          },
          include: conversationIncludeFor(current),
        });
        await recordManualRoutingAssignment(
          tx,
          current.tenantId,
          existing.id,
          current.membershipId,
          current.membershipId,
          routingAccess,
        );
        const passive = await hasPassiveStartLog(tx, current.tenantId, existing.id);
        await this.messages.createSystemMessage(
          tx,
          existing.id,
          current,
          startSystemNote(updated.protocol, passive ? "passivo" : "ativa"),
          now,
          { updateConversation: false },
        );
        return { conversation: updated, created: false, updated: true };
      }

      if (assignToSelf) {
        await this.assertAssignableMembership(
          tx,
          current.membershipId,
          current.tenantId,
          connection?.id ?? null,
          departmentId,
        );
      }
      const protocol = assignToSelf ? await this.nextProtocol(tx, current.tenantId) : null;
      const created = await tx.conversation.create({
        data: {
          tenantId: current.tenantId,
          contactId: contact.id,
          departmentId,
          connectionId: connection?.id ?? null,
          assignedMembershipId: assignToSelf ? current.membershipId : null,
          status,
          protocol,
          isGroup: dto.isGroup ?? false,
          conversationType: sourceGroup ? ConversationType.GROUP : ConversationType.DIRECT,
          externalChatId: sourceGroup?.externalChatId ?? null,
          externalGroupId: sourceGroup?.externalGroupId ?? null,
          groupName: sourceGroup?.groupName ?? null,
          groupImageUrl: sourceGroup?.groupImageUrl ?? null,
          groupSubjectUpdatedAt: sourceGroup?.groupSubjectUpdatedAt ?? null,
          groupMetadataJson: sourceGroup?.groupMetadataJson ?? undefined,
          lastMessagePreview: null,
          // A conversation without a first message still has an inbox movement:
          // its active opening. Persist it so database ordering matches the
          // timestamp exposed by the API instead of placing NULLs last.
          lastMessageAt: now,
        },
        include: conversationIncludeFor(current),
      });
      if (sourceGroup?.participants.length) {
        await tx.conversationParticipant.createMany({
          data: sourceGroup.participants.map((participant) => ({
            tenantId: current.tenantId,
            conversationId: created.id,
            externalParticipantId: participant.externalParticipantId,
            phone: participant.phone,
            lid: participant.lid,
            displayName: participant.displayName,
            isAdmin: participant.isAdmin,
            isSuperAdmin: participant.isSuperAdmin,
            active: participant.active,
            firstSeenAt: participant.firstSeenAt,
            lastSeenAt: participant.lastSeenAt,
          })),
        });
      }
      if (assignToSelf) {
        if (!sourceGroup && !dto.isGroup) {
          const routingAccess = await assertRoutingAssignmentAccess(
            tx,
            { ...created, protocol: null, assignedMembershipId: null },
            current.membershipId,
            current,
          );
          await recordManualRoutingAssignment(
            tx,
            current.tenantId,
            created.id,
            current.membershipId,
            current.membershipId,
            routingAccess,
          );
        }
        await this.messages.createSystemMessage(
          tx,
          created.id,
          current,
          startSystemNote(protocol, "ativa"),
          now,
          { updateConversation: false },
        );
      }
      const firstMessage = cleanNullable(dto.firstMessagePreview);
      if (firstMessage) {
        await this.messages.createInitialOutboundMessage(
          tx,
          created.id,
          current,
          firstMessage,
          now,
        );
      }
      const conversation = await tx.conversation.findUniqueOrThrow({
        where: { id: created.id },
        include: conversationIncludeFor(current),
      });
      return { conversation, created: true, updated: false };
    });

    if (result.created) {
      this.realtime.publishConversationCreated({
        tenantId: current.tenantId,
        conversationId: result.conversation.id,
      });
    } else if (result.updated) {
      this.realtime.publishConversationUpdated({
        tenantId: current.tenantId,
        conversationId: result.conversation.id,
        reason: "assignment.updated",
      });
    }
    await this.populateCustomerAdditionalFields([result.conversation], current);
    return this.serialize(result.conversation, current);
  }

  @Patch(":id/assignee")
  @RequireAnyPermission("messages.send", "conversations.assign")
  async assign(
    @Param("id") id: string,
    @Body() dto: AssignConversationDto,
    @CurrentUser() current: AuthenticatedUser,
    authorization: "individual" | "bulk" = "individual",
  ) {
    const requiredPermission = dto.self ? "messages.send" : "conversations.assign";
    if (authorization === "individual" && !current.permissions?.includes(requiredPermission)) {
      throw new ForbiddenException("Permissão insuficiente.");
    }
    let conversation = await this.findVisibleConversation(id, current);
    const targetMembershipId = dto.unassign
      ? null
      : dto.self
        ? current.membershipId
        : dto.membershipId;

    if (!dto.unassign && !targetMembershipId) {
      throw new BadRequestException("Informe um atendente ou use self=true.");
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`SELECT id FROM tenants WHERE id=${current.tenantId} FOR SHARE`);
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM conversations WHERE "tenantId"=${current.tenantId} AND id=${id} FOR UPDATE`,
      );
      conversation = await this.findVisibleConversation(id, current, tx);
      const routingAccess = await assertRoutingAssignmentAccess(
        tx,
        conversation,
        targetMembershipId ?? null,
        current,
        dto.interventionReason,
      );

      if (targetMembershipId && conversation.connectionId) {
        await assertProductConnectionUse(tx, current.tenantId, conversation.connectionId, "chat");
      }
      const protocol =
        conversation.protocol ??
        (targetMembershipId ? await this.nextProtocol(tx, current.tenantId) : null);
      const departmentId = targetMembershipId
        ? dto.self
          ? authorization === "bulk"
            ? await this.resolveDepartmentId(dto.departmentId, current, conversation.connectionId!)
            : await this.resolveAssignedDepartmentId(
                dto.departmentId,
                conversation.departmentId,
                conversation.connectionId,
                current,
              )
          : await this.resolveTransferDepartmentId(
              dto.departmentId,
              conversation.departmentId,
              conversation.connectionId,
              current,
            )
        : null;
      if (targetMembershipId) {
        if (dto.self && !departmentId) {
          throw new BadRequestException("Selecione um departamento para iniciar o atendimento.");
        }
        if (departmentId) {
          await this.assertDepartmentForConnection(
            departmentId,
            conversation.connectionId!,
            current,
            tx,
          );
        }
        await this.assertAssignableMembership(
          tx,
          targetMembershipId,
          current.tenantId,
          conversation.connectionId,
          departmentId,
        );
      }
      await retakeAi(tx, current.tenantId, conversation.id, current.membershipId);
      const updated = await tx.conversation.update({
        where: { id: conversation.id },
        data: {
          assignedMembershipId: targetMembershipId,
          departmentId: targetMembershipId ? (departmentId ?? undefined) : undefined,
          status: targetMembershipId ? ConversationStatus.EM_ANDAMENTO : ConversationStatus.ABERTA,
          protocol,
          lastMessageAt: conversation.lastMessageAt ?? new Date(),
        },
        include: conversationIncludeFor(current),
      });
      await this.botFlows?.stop(tx, current.tenantId, conversation.id);
      await recordManualRoutingAssignment(
        tx,
        current.tenantId,
        conversation.id,
        current.membershipId,
        targetMembershipId ?? null,
        routingAccess,
        dto.interventionReason,
      );
      const targetName = targetMembershipId
        ? await this.membershipDisplayName(tx, targetMembershipId, current.tenantId)
        : null;
      const passive = await hasPassiveStartLog(tx, current.tenantId, conversation.id);
      await this.messages.createSystemMessage(
        tx,
        conversation.id,
        current,
        assignmentSystemNote(conversation, updated, targetName, passive),
      );
      return tx.conversation.findUniqueOrThrow({
        where: { id: conversation.id },
        include: conversationIncludeFor(current),
      });
    });
    this.realtime.publishAssignmentUpdated({
      tenantId: current.tenantId,
      conversationId: updated.id,
      previousMembershipId: conversation.assignedMembershipId,
      membershipId: updated.assignedMembershipId,
      departmentId: updated.departmentId,
      updatedAt: updated.updatedAt,
    });
    this.realtime.publishConversationUpdated({
      tenantId: current.tenantId,
      conversationId: updated.id,
      reason: "assignment.updated",
    });

    await this.populateCustomerAdditionalFields([updated], current);
    return this.serialize(updated, current);
  }

  @Get(":id/transfer-options")
  @RequirePermissions("conversations.assign")
  async transferOptions(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    const conversation = await this.findVisibleConversation(id, current);
    if (!conversation.connectionId) {
      return { membershipIds: [], departmentIds: [] };
    }

    const [memberships, departments] = await Promise.all([
      this.prisma.tenantMembership.findMany({
        where: {
          tenantId: current.tenantId,
          status: MembershipStatus.ACTIVE,
          user: { status: "ACTIVE" },
        },
        select: {
          id: true,
          role: { select: { key: true, metadata: true } },
        },
      }),
      this.prisma.department.findMany({
        where: {
          tenantId: current.tenantId,
          active: true,
          AND: [departmentIdAccess(current)],
          ...departmentForConnectionAccess(current, conversation.connectionId),
        },
        select: { id: true },
      }),
    ]);

    return {
      membershipIds: memberships
        .filter(
          (membership) =>
            membership.role.key === "tenant_admin" ||
            (roleConnectionIds(membership.role) ?? []).includes(conversation.connectionId!),
        )
        .map((membership) => membership.id),
      departmentIds: departments.map((department) => department.id),
    };
  }

  @Patch(":id/department")
  @RequirePermissions("conversations.assign")
  async transferDepartment(
    @Param("id") id: string,
    @Body() dto: TransferDepartmentDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    let conversation = await this.findVisibleConversation(id, current);
    if (!conversation.connectionId) {
      throw new BadRequestException("Conversa sem instância vinculada.");
    }
    await this.assertDepartmentForConnection(dto.departmentId, conversation.connectionId, current);
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`SELECT id FROM tenants WHERE id=${current.tenantId} FOR SHARE`);
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM conversations WHERE "tenantId"=${current.tenantId} AND id=${id} FOR UPDATE`,
      );
      conversation = await this.findVisibleConversation(id, current, tx);
      if (!conversation.connectionId)
        throw new BadRequestException("Conversa sem instância vinculada.");
      if (
        typeof (tx.department as Partial<Prisma.TransactionClient["department"]>).findFirst ===
        "function"
      ) {
        await this.assertDepartmentForConnection(
          dto.departmentId,
          conversation.connectionId!,
          current,
          tx,
        );
      }
      if (conversation.assignedMembershipId) {
        await this.assertAssignableMembership(
          tx,
          conversation.assignedMembershipId,
          current.tenantId,
          conversation.connectionId,
          dto.departmentId,
        );
      }
      await retakeAi(tx, current.tenantId, conversation.id, current.membershipId);
      const saved = await tx.conversation.update({
        where: { id: conversation.id },
        data: {
          departmentId: dto.departmentId,
        },
        include: conversationIncludeFor(current),
      });
      const department = await tx.department.findUnique({
        where: { id: dto.departmentId },
        select: { name: true },
      });
      await this.messages.createSystemMessage(
        tx,
        conversation.id,
        current,
        `Conversa transferida para o departamento ${department?.name ?? "selecionado"}.`,
      );
      return tx.conversation.findUniqueOrThrow({
        where: { id: saved.id },
        include: conversationIncludeFor(current),
      });
    });
    this.realtime.publishAssignmentUpdated({
      tenantId: current.tenantId,
      conversationId: updated.id,
      previousMembershipId: conversation.assignedMembershipId,
      membershipId: updated.assignedMembershipId,
      departmentId: updated.departmentId,
      updatedAt: updated.updatedAt,
    });
    this.realtime.publishConversationUpdated({
      tenantId: current.tenantId,
      conversationId: updated.id,
      reason: "department.updated",
    });
    await this.populateCustomerAdditionalFields([updated], current);
    return this.serialize(updated, current);
  }

  @Post("bulk-close")
  @RequirePermissions("chat.bulk_actions.execute")
  async bulkClose(
    @Body() dto: BulkCloseConversationsDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    const conversationIds = await this.resolveBulkConversationIds(dto, current);
    const where: Prisma.ConversationWhereInput = {
      AND: [
        {
          tenantId: current.tenantId,
          archivedAt: null,
          status: { not: ConversationStatus.FECHADA },
        },
        conversationVisibilityWhere(current),
        { id: { in: conversationIds } },
      ],
    };
    let closedIds: string[] = [];
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        closedIds = await this.prisma.$transaction(
          async (tx) => {
            const conversations = await tx.conversation.findMany({
              where,
              select: { id: true, protocol: true },
              orderBy: { id: "asc" },
            });
            if (conversations.length === 0) return [];

            const now = new Date();
            const closedAt = new Date(now.getTime() + 1);
            const missingProtocolCount = conversations.filter((item) => !item.protocol).length;
            let legacyNext = 0;
            if (
              !(tx as { protocolSequenceCounter?: unknown }).protocolSequenceCounter &&
              missingProtocolCount
            ) {
              const counter = await tx.conversationProtocolCounter.upsert({
                where: { tenantId: current.tenantId },
                update: { lastNumber: { increment: missingProtocolCount } },
                create: { tenantId: current.tenantId, lastNumber: missingProtocolCount },
              });
              legacyNext = counter.lastNumber - missingProtocolCount + 1;
            }
            const rows = [];
            for (const conversation of conversations) {
              const protocol =
                conversation.protocol ??
                ((tx as { protocolSequenceCounter?: unknown }).protocolSequenceCounter
                  ? (await nextProtocol(tx, current.tenantId, ProtocolModule.CHAT, now)).protocol
                  : String(legacyNext++).padStart(6, "0"));
              rows.push({
                id: conversation.id,
                protocol,
                startNote: `Conversa iniciada - protocolo ${protocol}.`,
                endNote: `Conversa encerrada - protocolo ${protocol}.`,
              });
            }

            for (const batch of chunk(rows, BULK_CLOSE_WRITE_BATCH_SIZE)) {
              const expectedStarts = new Map(batch.map((row) => [row.id, row.startNote]));
              const existingStarts = await tx.message.findMany({
                where: {
                  tenantId: current.tenantId,
                  conversationId: { in: batch.map((row) => row.id) },
                  type: MessageType.SYSTEM,
                  content: { startsWith: "Conversa iniciada - protocolo " },
                },
                select: { conversationId: true, content: true },
              });
              const conversationsWithStart = new Set(
                existingStarts
                  .filter(
                    (message) => message.content === expectedStarts.get(message.conversationId),
                  )
                  .map((message) => message.conversationId),
              );
              const messages = batch.flatMap((row) => [
                ...(conversationsWithStart.has(row.id)
                  ? []
                  : [
                      {
                        tenantId: current.tenantId,
                        conversationId: row.id,
                        direction: MessageDirection.SYSTEM,
                        type: MessageType.SYSTEM,
                        authorMembershipId: current.membershipId,
                        content: row.startNote,
                        createdAt: now,
                      },
                    ]),
                {
                  tenantId: current.tenantId,
                  conversationId: row.id,
                  direction: MessageDirection.SYSTEM,
                  type: MessageType.SYSTEM,
                  authorMembershipId: current.membershipId,
                  content: row.endNote,
                  createdAt: closedAt,
                },
              ]);
              if (messages.length > 0) {
                await tx.message.createMany({ data: messages });
              }

              const values = Prisma.join(
                batch.map(
                  (row) =>
                    Prisma.sql`(${row.id}::text, ${row.protocol}::text, ${row.endNote}::text)`,
                ),
              );
              await tx.$executeRaw(Prisma.sql`
                UPDATE "conversations" AS conversation
                SET
                  "status" = 'FECHADA'::"ConversationStatus",
                  "protocol" = source.protocol,
                  "closedAt" = ${closedAt},
                  "unreadCount" = 0,
                  "inboxArchivedAt" = NULL,
                  "lastMessageAt" = ${closedAt},
                  "lastMessagePreview" = source.end_note,
                  "updatedAt" = ${closedAt}
                FROM (VALUES ${values}) AS source(id, protocol, end_note)
                WHERE conversation."tenantId" = ${current.tenantId}
                  AND conversation.id = source.id
              `);

              await tx.lead.updateMany({
                where: {
                  tenantId: current.tenantId,
                  conversationId: { in: batch.map((row) => row.id) },
                  status: { in: ["NEW", "QUEUED", "ASSIGNED"] },
                },
                data: { status: "DISCARDED", discardedAt: now },
              });
            }
            return rows.map((row) => row.id);
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 60_000 },
        );
        break;
      } catch (error) {
        if ((error as { code?: string }).code !== "P2034" || attempt === 2) throw error;
      }
    }
    for (const conversationId of closedIds) {
      this.realtime.publishConversationUpdated({
        tenantId: current.tenantId,
        conversationId,
        reason: "status.updated",
      });
    }
    const closedSet = new Set(closedIds);
    return {
      closed: closedIds.length,
      succeeded: closedIds,
      failed: conversationIds
        .filter((conversationId) => !closedSet.has(conversationId))
        .map((conversationId) => ({
          conversationId,
          message: "Conversa não encontrada, sem acesso ou não elegível para encerramento.",
        })),
    };
  }

  @Post("bulk-start")
  @RequirePermissions("chat.bulk_actions.execute")
  async bulkStart(
    @Body() dto: BulkStartConversationsDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    const conversationIds = await this.resolveBulkConversationIds(dto, current, {
      startableOnly: true,
    });
    return this.runBulkConversationAction(conversationIds, async (conversationId) => {
      await this.assign(
        conversationId,
        { self: true, departmentId: dto.departmentId },
        current,
        "bulk",
      );
    });
  }

  @Post("bulk-options")
  @RequirePermissions("chat.bulk_actions.execute")
  async bulkOptions(
    @Body() dto: BulkConversationSelectionDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    const startedOnly = dto.action === "transfer";
    const startableOnly = dto.action === "start";
    const countWhere = await this.buildBulkSelectionWhere(dto, current, {
      omitTab: true,
      startedOnly,
      startableOnly,
    });
    const counts = await this.countTabs(countWhere, current);
    if (!dto.tab && !dto.tabs?.length && !dto.conversationIds?.length) {
      return { counts, departmentRequired: true, departments: [], agents: [] };
    }
    const conversationIds = await this.resolveBulkConversationIds(dto, current, {
      startedOnly,
      startableOnly,
    });
    const conversations = await this.prisma.conversation.findMany({
      where: {
        AND: [
          { tenantId: current.tenantId, archivedAt: null, id: { in: conversationIds } },
          conversationVisibilityWhere(current),
        ],
      },
      select: { connectionId: true },
    });
    const connectionIds = Array.from(
      new Set(conversations.map((conversation) => conversation.connectionId).filter(Boolean)),
    ) as string[];
    if (connectionIds.length === 0)
      return { counts, departmentRequired: true, departments: [], agents: [] };

    const [departments, memberships] = await Promise.all([
      this.prisma.department.findMany({
        where: {
          tenantId: current.tenantId,
          active: true,
          ...{
            AND: [
              departmentIdAccess(current),
              ...connectionIds.map((connectionId) =>
                departmentForConnectionAccess(current, connectionId),
              ),
            ],
          },
        },
        select: {
          id: true,
          name: true,
        },
        orderBy: { name: "asc" },
      }),
      this.prisma.tenantMembership.findMany({
        where: {
          tenantId: current.tenantId,
          status: MembershipStatus.ACTIVE,
          user: { status: "ACTIVE" },
        },
        select: {
          id: true,
          presentationName: true,
          role: { select: { key: true, metadata: true } },
        },
      }),
    ]);
    const departmentRequired = true;
    return {
      counts,
      departmentRequired,
      departments: departments.map(({ id, name }) => ({ id, name })),
      agents: memberships
        .filter(
          (membership) =>
            membership.role.key === "tenant_admin" ||
            connectionIds.every((connectionId) =>
              (roleConnectionIds(membership.role) ?? []).includes(connectionId),
            ),
        )
        .map((membership) => ({
          id: membership.id,
          name: membership.presentationName?.trim() || "Atendente",
        }))
        .sort((left, right) => left.name.localeCompare(right.name, "pt-BR")),
    };
  }

  @Post("bulk-transfer")
  @RequirePermissions("chat.bulk_actions.execute")
  async bulkTransfer(
    @Body() dto: BulkTransferConversationsDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    if (dto.mode !== "status" && !dto.targetId) {
      throw new BadRequestException("Selecione o destino da transferência.");
    }
    if (dto.mode === "status" && !dto.status) {
      throw new BadRequestException("Selecione o status da transferência.");
    }
    const conversationIds = await this.resolveBulkConversationIds(dto, current, {
      startedOnly: true,
    });
    return this.runBulkConversationAction(conversationIds, async (conversationId) => {
      if (dto.mode === "department") {
        await this.transferDepartment(conversationId, { departmentId: dto.targetId! }, current);
        return;
      }
      if (dto.mode === "agent") {
        await this.assign(conversationId, { membershipId: dto.targetId! }, current, "bulk");
        return;
      }
      await this.updateStatus(
        conversationId,
        { status: dto.status === "fila" ? "aberta" : "aguardando" },
        current,
        "bulk",
      );
    });
  }

  @Patch(":id/status")
  @RequireAnyPermission("messages.send", "conversations.assign")
  async updateStatus(
    @Param("id") id: string,
    @Body() dto: UpdateConversationStatusDto,
    @CurrentUser() current: AuthenticatedUser,
    authorization: "individual" | "bulk" = "individual",
  ) {
    const conversation = await this.findVisibleConversation(id, current);
    const target = parseStatus(dto.status);

    const requiredPermission =
      target === ConversationStatus.FECHADA ? "messages.send" : "conversations.assign";
    if (authorization === "individual" && !current.permissions?.includes(requiredPermission)) {
      throw new ForbiddenException("Permissão insuficiente.");
    }

    assertConversationStatusChange(conversation.status, target);

    if (
      conversation.status === ConversationStatus.FECHADA &&
      target !== ConversationStatus.FECHADA
    ) {
      throw new BadRequestException("Conversa encerrada não pode ser reaberta por este endpoint.");
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const protocol =
        target === ConversationStatus.EM_ANDAMENTO && !conversation.protocol
          ? await this.nextProtocol(tx, current.tenantId)
          : conversation.protocol;
      const assignedMembershipId =
        target === ConversationStatus.ABERTA
          ? null
          : target === ConversationStatus.EM_ANDAMENTO && !conversation.assignedMembershipId
            ? current.membershipId
            : conversation.assignedMembershipId;

      if (assignedMembershipId) {
        await this.assertAssignableMembership(
          tx,
          assignedMembershipId,
          current.tenantId,
          conversation.connectionId,
          conversation.departmentId,
        );
      }

      await retakeAi(tx, current.tenantId, conversation.id, current.membershipId);
      const updated = await tx.conversation.update({
        where: { id: conversation.id },
        data: {
          status: target,
          assignedMembershipId,
          protocol,
          closedAt: target === ConversationStatus.FECHADA ? new Date() : conversation.closedAt,
          lastMessageAt: conversation.lastMessageAt ?? new Date(),
        },
        include: conversationIncludeFor(current),
      });
      await this.messages.createSystemMessage(
        tx,
        conversation.id,
        current,
        statusSystemNote(target),
        new Date(),
        { updateConversation: false },
      );
      return tx.conversation.findUniqueOrThrow({
        where: { id: updated.id },
        include: conversationIncludeFor(current),
      });
    });
    this.realtime.publishConversationUpdated({
      tenantId: current.tenantId,
      conversationId: updated.id,
      reason: "status.updated",
    });
    if (conversation.assignedMembershipId !== updated.assignedMembershipId) {
      this.realtime.publishAssignmentUpdated({
        tenantId: current.tenantId,
        conversationId: updated.id,
        previousMembershipId: conversation.assignedMembershipId,
        membershipId: updated.assignedMembershipId,
        departmentId: updated.departmentId,
        updatedAt: updated.updatedAt,
      });
    }

    await this.populateCustomerAdditionalFields([updated], current);
    return this.serialize(updated, current);
  }

  private async runBulkConversationAction(
    conversationIds: string[],
    action: (conversationId: string) => Promise<void>,
  ) {
    const succeeded: string[] = [];
    const failed: Array<{ conversationId: string; message: string }> = [];
    for (const conversationId of conversationIds) {
      try {
        await action(conversationId);
        succeeded.push(conversationId);
      } catch (error) {
        failed.push({
          conversationId,
          message:
            error instanceof Error ? error.message : "Não foi possível processar a conversa.",
        });
      }
    }
    return { succeeded, failed };
  }

  private async resolveBulkConversationIds(
    selection: BulkConversationSelectionDto,
    current: AuthenticatedUser,
    options: { startedOnly?: boolean; startableOnly?: boolean } = {},
  ) {
    if (selection.conversationIds?.length) {
      if (!options.startedOnly && !options.startableOnly) return selection.conversationIds;
      const eligible = await this.prisma.conversation.findMany({
        where: {
          AND: [
            {
              tenantId: current.tenantId,
              archivedAt: null,
              id: { in: selection.conversationIds },
              protocol: { not: null },
              status: { not: ConversationStatus.FECHADA },
            },
            ...(options.startedOnly ? [{ protocol: { not: null } }] : []),
            ...(options.startableOnly ? [bulkStartableConversationWhere()] : []),
            conversationVisibilityWhere(current),
          ],
        },
        select: { id: true },
        orderBy: { id: "asc" },
      });
      return eligible.map((conversation) => conversation.id);
    }
    if (!selection.tab && !selection.tabs?.length) {
      throw new BadRequestException("Selecione ao menos uma aba de conversas.");
    }
    const where = await this.buildBulkSelectionWhere(selection, current, options);
    const conversations = await this.prisma.conversation.findMany({
      where,
      select: { id: true },
      orderBy: { id: "asc" },
    });
    return conversations.map((conversation) => conversation.id);
  }

  private async buildBulkSelectionWhere(
    selection: BulkConversationSelectionDto,
    current: AuthenticatedUser,
    options: { omitTab?: boolean; startedOnly?: boolean; startableOnly?: boolean } = {},
  ) {
    const selectedTabs = selection.tabs?.length ? selection.tabs : undefined;
    const baseWhere = await this.buildWhere(
      current,
      {
        tab: selectedTabs ? undefined : selection.tab,
        q: selection.q,
        source: selection.source,
        onlyUnread: selection.onlyUnread ? "true" : undefined,
        contactFilters: selection.contactFilters,
      },
      { omitTab: options.omitTab || Boolean(selectedTabs) },
    );
    const filters: Prisma.ConversationWhereInput[] = [baseWhere];
    if (options.startedOnly) {
      filters.push({ protocol: { not: null }, status: { not: ConversationStatus.FECHADA } });
    }
    if (options.startableOnly) filters.push(bulkStartableConversationWhere());
    if (!options.omitTab && selectedTabs) {
      filters.push({ OR: selectedTabs.map((tab) => tabWhere(tab, current)) });
    }
    if (selection.customerIds?.length) {
      filters.push({ contact: { customerId: { in: selection.customerIds } } });
    }
    if (selection.instances?.length) {
      filters.push({
        OR: [
          { connectionId: { in: selection.instances } },
          { connection: { externalReference: { in: selection.instances } } },
        ],
      });
    }
    return { AND: filters } satisfies Prisma.ConversationWhereInput;
  }

  private async buildWhere(
    current: AuthenticatedUser,
    query: ListConversationsQueryDto,
    options: { omitTab?: boolean; omitMessageVisibility?: boolean } = {},
  ) {
    const filters: Prisma.ConversationWhereInput[] = [
      ...(options.omitMessageVisibility ? [] : [chatMessageVisibilityWhere()]),
      {
        tenantId: current.tenantId,
        archivedAt: null,
      },
      await this.visibilityWhere(current),
      pendingLeadVisibilityWhere(current),
      await foldedSearchWhere(
        this.prisma,
        "Conversation",
        { tenantId: current.tenantId },
        this.searchWhere(query),
      ),
      ...(query.contactFilters
        ? [await chatContactFiltersWhere(this.prisma, current, query.contactFilters)]
        : []),
    ];

    if (!options.omitTab) filters.push(tabWhere(query.tab, current));
    if (query.source === "humano") filters.push({ assignedMembershipId: { not: null } });
    if (query.source === "bots") filters.push({ assignedMembershipId: null });
    if (query.source === "privado") filters.push({ isGroup: false });
    if (query.source === "grupos") filters.push({ isGroup: true });
    if (query.onlyUnread === "true") filters.push({ unreadCount: { gt: 0 } });
    if (query.customerId) filters.push({ contact: { customerId: query.customerId } });
    if (query.instance) {
      filters.push({
        OR: [
          { connection: { externalReference: query.instance } },
          { connectionId: query.instance },
        ],
      });
    }
    if (query.contactId) filters.push({ contactId: query.contactId });
    if (query.status) filters.push({ status: parseStatus(query.status) });
    if (query.departmentId) filters.push({ departmentId: query.departmentId });

    return { AND: filters.filter(Boolean) } satisfies Prisma.ConversationWhereInput;
  }

  private async visibilityWhere(
    current: AuthenticatedUser,
  ): Promise<Prisma.ConversationWhereInput> {
    return conversationVisibilityWhere(current);
  }

  private searchWhere(query: ListConversationsQueryDto): Prisma.ConversationWhereInput {
    const q = query.q?.trim();
    if (!q) return {};
    const digits = q.replace(/\D/g, "");
    const or: Prisma.ConversationWhereInput[] = [
      { protocol: { contains: q, mode: "insensitive" } },
      { groupName: { contains: q, mode: "insensitive" } },
      { lastMessagePreview: { contains: q, mode: "insensitive" } },
      { contact: { name: { contains: q, mode: "insensitive" } } },
      { contact: { phone: { contains: q, mode: "insensitive" } } },
      { contact: { departmentName: { contains: q, mode: "insensitive" } } },
      { contact: { customerDepartment: { name: { contains: q, mode: "insensitive" } } } },
      { department: { name: { contains: q, mode: "insensitive" } } },
      { connection: { name: { contains: q, mode: "insensitive" } } },
      { connection: { externalReference: { contains: q, mode: "insensitive" } } },
      { assignedMembership: { presentationName: { contains: q, mode: "insensitive" } } },
      { contact: { customer: { name: { contains: q, mode: "insensitive" } } } },
    ];
    if (digits) {
      or.push({ contact: { normalizedPhone: { contains: digits, mode: "insensitive" } } });
    }
    return {
      OR: or,
    };
  }

  private countTabs(baseWhere: Prisma.ConversationWhereInput, current: AuthenticatedUser) {
    return this.prisma
      .$transaction([
        this.prisma.conversation.count({
          where: { AND: [baseWhere, tabWhere("ativas", current)] },
        }),
        this.prisma.conversation.count({
          where: { AND: [baseWhere, tabWhere("standby", current)] },
        }),
        this.prisma.conversation.count({
          where: { AND: [baseWhere, tabWhere("fila", current)] },
        }),
        this.prisma.conversation.count({
          where: { AND: [baseWhere, tabWhere("leads", current)] },
        }),
      ])
      .then(([ativas, standby, fila, leads]) => ({ ativas, standby, fila, leads }));
  }

  private async findVisibleConversation(
    id: string,
    current: AuthenticatedUser,
    db: Pick<Prisma.TransactionClient, "conversation"> = this.prisma,
  ) {
    // Explicit authorized access may prepare the first message; only automatic lists
    // exclude catalog-only groups. This is internal, never a query-string bypass.
    const where = await this.buildWhere(
      current,
      {
        page: 1,
        pageSize: 1,
      } as ListConversationsQueryDto,
      { omitMessageVisibility: true },
    );
    const conversation = await db.conversation.findFirst({
      where: { AND: [where, { id }] },
      include: conversationIncludeFor(current),
    });
    if (!conversation) throw new NotFoundException("Conversa não encontrada.");
    return conversation;
  }

  private async resolveDepartmentId(
    departmentId: string | null | undefined,
    current: AuthenticatedUser,
    connectionId: string,
    db: Pick<Prisma.TransactionClient, "department"> = this.prisma,
  ) {
    if (departmentId) {
      await this.assertDepartmentForConnection(departmentId, connectionId, current, db);
      return departmentId;
    }
    throw new BadRequestException("Selecione um departamento para iniciar o atendimento.");
  }

  private async resolveAssignedDepartmentId(
    requestedDepartmentId: string | null | undefined,
    existingDepartmentId: string | null | undefined,
    connectionId: string | null | undefined,
    current: AuthenticatedUser,
  ) {
    if (requestedDepartmentId) {
      if (connectionId) {
        await this.assertDepartmentForConnection(requestedDepartmentId, connectionId, current);
      }
      return requestedDepartmentId;
    }
    if (existingDepartmentId) {
      if (!connectionId) return existingDepartmentId;
      try {
        await this.assertDepartmentForConnection(existingDepartmentId, connectionId, current);
        return existingDepartmentId;
      } catch (error) {
        if (!(error instanceof BadRequestException)) throw error;
      }
    }
    if (!connectionId) return null;
    return this.resolveDepartmentId(undefined, current, connectionId);
  }

  private async resolveTransferDepartmentId(
    requestedDepartmentId: string | null | undefined,
    existingDepartmentId: string | null | undefined,
    connectionId: string | null | undefined,
    current: AuthenticatedUser,
  ) {
    if (requestedDepartmentId && connectionId) {
      await this.assertDepartmentForConnection(requestedDepartmentId, connectionId, current);
    }
    return requestedDepartmentId ?? existingDepartmentId ?? null;
  }

  private async resolveConversationConnection(
    connectionId: string | null | undefined,
    current: AuthenticatedUser,
    contact?: { instance: string | null; instanceIds: string[] },
    db: Prisma.TransactionClient = this.prisma,
  ) {
    // An explicit choice made in the UI must always win.  Including the
    // contact's other instances in this query made `findFirst` return the
    // oldest connection instead of the selected one, which in turn reopened
    // the conversation from a different WhatsApp instance.
    if (connectionId) {
      const selectedConnection = await db.messagingConnection.findFirst({
        where: {
          AND: [{ id: connectionId }, connectionIdAccess(current)],
          tenantId: current.tenantId,
          archivedAt: null,
        },
      });
      if (!selectedConnection) {
        throw new BadRequestException("Connection inexistente para este tenant.");
      }
      const linkedConnectionKeys = uniqueValues([
        ...(contact?.instanceIds ?? []),
        contact?.instance,
      ]);
      const selectedConnectionKeys = uniqueValues([
        selectedConnection.id,
        selectedConnection.externalReference,
        selectedConnection.name,
      ]);
      if (
        current.roleKey !== "tenant_admin" &&
        linkedConnectionKeys.length > 0 &&
        !selectedConnectionKeys.some((key) => linkedConnectionKeys.includes(key))
      ) {
        throw new ForbiddenException("A instância selecionada não está vinculada ao contato.");
      }
      await assertProductConnectionUse(db, current.tenantId, selectedConnection.id, "chat");
      return this.assertUsableConversationConnection(selectedConnection);
    }

    const connectionKeys = uniqueValues([...(contact?.instanceIds ?? []), contact?.instance]);

    const connection = connectionKeys.length
      ? await db.messagingConnection.findFirst({
          where: {
            tenantId: current.tenantId,
            archivedAt: null,
            ...connectionIdAccess(current),
            OR: [
              { id: { in: connectionKeys } },
              { externalReference: { in: connectionKeys } },
              { name: { in: connectionKeys } },
            ],
          },
          orderBy: { createdAt: "asc" },
        })
      : null;

    if (!connection && current.roleKey !== "tenant_admin")
      throw new ForbiddenException("Selecione uma instância permitida pelo perfil.");
    if (!connection) return null;
    await assertProductConnectionUse(db, current.tenantId, connection.id, "chat");
    return this.assertUsableConversationConnection(connection);
  }

  private assertUsableConversationConnection(connection: {
    id: string;
    providerType: MessagingProviderType;
    externalReference: string | null;
    status: MessagingConnectionStatus;
    serviceEnabled: boolean;
  }) {
    if (
      (connection.providerType !== MessagingProviderType.EVOLUTION &&
        connection.providerType !== MessagingProviderType.META_CLOUD) ||
      !connection.externalReference
    ) {
      throw new BadRequestException("Selecione uma instância WhatsApp válida.");
    }
    if (connection.status !== MessagingConnectionStatus.CONNECTED) {
      throw new BadRequestException("A connection WhatsApp precisa estar conectada.");
    }
    if (connection.serviceEnabled === false) {
      throw new BadRequestException("O atendimento desta instância está pausado.");
    }
    return connection;
  }

  private async assertDepartmentForConnection(
    departmentId: string,
    connectionId: string,
    current: AuthenticatedUser,
    db: Pick<Prisma.TransactionClient, "department"> &
      Partial<Pick<Prisma.TransactionClient, "$queryRaw">> = this.prisma,
  ) {
    if (
      db.$queryRaw &&
      !(await lockActiveDepartmentForConversation(db as Prisma.TransactionClient, {
        tenantId: current.tenantId,
        departmentId,
        connectionId,
      }))
    ) {
      throw new BadRequestException("Departamento não liberado para esta instância.");
    }
    const department = await db.department.findFirst({
      where: {
        tenantId: current.tenantId,
        active: true,
        AND: [{ id: departmentId }, departmentIdAccess(current)],
        ...departmentForConnectionAccess(current, connectionId),
      },
    });
    const scoped =
      current.roleKey === "tenant_admin" ||
      (current.chatScopes ?? []).some(
        (scope) =>
          scope.connectionId === connectionId &&
          (scope.allDepartments === true || scope.departmentIds.includes(departmentId)),
      ) ||
      (!current.chatScopes &&
        (current.connectionIds ?? []).includes(connectionId) &&
        (current.chatDepartmentIds === null ||
          (current.chatDepartmentIds ?? []).includes(departmentId)));
    if (!department || !scoped) {
      throw new BadRequestException("Departamento não liberado para esta instância.");
    }
  }

  private async assertAssignableMembership(
    tx: Prisma.TransactionClient,
    membershipId: string,
    tenantId: string,
    connectionId: string | null,
    departmentId: string | null,
  ) {
    const membership = await tx.tenantMembership.findFirst({
      where: {
        id: membershipId,
        tenantId,
        status: MembershipStatus.ACTIVE,
        user: { status: "ACTIVE" },
      },
      include: { role: true, departments: true },
    });
    if (!membership)
      throw new BadRequestException("Atendente inexistente ou inativo para este tenant.");
    if (membership.role.key === "tenant_admin") return;
    if (connectionId && !(roleConnectionIds(membership.role) ?? []).includes(connectionId)) {
      throw new BadRequestException("O perfil do atendente não permite esta instância no Chat.");
    }
    if (departmentId) {
      const departmentAllowed = connectionId
        ? roleChatScopes(membership.role).some(
            (scope) =>
              scope.connectionId === connectionId &&
              (scope.allDepartments === true || scope.departmentIds.includes(departmentId)),
          )
        : roleChatDepartmentIds(membership.role) === null ||
          (roleChatDepartmentIds(membership.role) ?? []).includes(departmentId);
      if (!departmentAllowed) {
        throw new BadRequestException(
          "O perfil do atendente não permite este departamento no Chat.",
        );
      }
    }
  }

  private async nextProtocol(tx: Prisma.TransactionClient, tenantId: string) {
    return (await nextProtocol(tx, tenantId, ProtocolModule.CHAT)).protocol;
  }

  private async membershipDisplayName(
    tx: Prisma.TransactionClient,
    membershipId: string,
    tenantId: string,
  ) {
    const membership = await tx.tenantMembership.findFirst({
      where: { id: membershipId, tenantId },
      include: { user: { select: { email: true } } },
    });
    return (
      membership?.presentationName?.trim() ?? membership?.user.email ?? "atendente selecionado"
    );
  }

  private async pendingScheduledConversationIds(conversationIds: string[], tenantId: string) {
    if (conversationIds.length === 0) return new Set<string>();
    const rows = await this.prisma.$queryRaw<Array<{ conversationId: string | null }>>(
      Prisma.sql`
        SELECT "payload"->>'conversationId' AS "conversationId"
        FROM "schedules"
        WHERE "tenantId" = ${tenantId}
          AND "executionStatus" IN ('PENDING', 'CLAIMED', 'QUEUED')
          AND "completedAt" IS NULL
          AND "payload"->>'conversationId' IN (${Prisma.join(conversationIds)})
      `,
    );
    return new Set(
      rows.flatMap((row) =>
        typeof row.conversationId === "string" && row.conversationId ? [row.conversationId] : [],
      ),
    );
  }

  private async populateCustomerAdditionalFields(
    conversations: ConversationWithRelations[],
    current: AuthenticatedUser,
  ) {
    if (!canReadContactAdditionalFields(current)) return;
    const customers = conversations.flatMap((item) => {
      const customer = item.contact?.customer;
      return customer?.tenantId === current.tenantId && !customer.archivedAt ? [customer] : [];
    });
    const ids = [...new Set(customers.map((customer) => customer.id))];
    if (!ids.length) return;
    type FieldValue = Parameters<typeof projectContactAdditionalFields>[1][number];
    // A nested Prisma relation implicitly selects the value row's ID. Chat deliberately
    // has only the five reviewed value columns, so load the bounded visible set explicitly.
    const rows = await this.prisma.$queryRaw<Array<FieldValue & { customerId: string }>>(Prisma.sql`
      SELECT v."tenantId", v."customerId", v."fieldId", v."field_table" AS "fieldTable", v."value",
        json_build_object('tenantId', f."tenantId", 'table', f."table", 'archivedAt', f."archivedAt",
          'label', f."label", 'variableKey', f."variableKey", 'type', f."type", 'mask', f."mask") AS "field"
      FROM "customer_custom_field_values" v
      JOIN "contact_custom_fields" f ON f."tenantId" = v."tenantId" AND f."id" = v."fieldId" AND f."table" = v."field_table"
      WHERE v."tenantId" = ${current.tenantId} AND v."customerId" IN (${Prisma.join(ids)})
        AND v."field_table" = 'CUSTOMERS'::"CustomFieldTable" AND f."archivedAt" IS NULL
    `);
    for (const customer of customers) {
      (customer as typeof customer & { customFieldValues: FieldValue[] }).customFieldValues =
        rows.filter((row) => row.customerId === customer.id);
    }
  }

  private serialize(conversation: ConversationWithRelations, current: AuthenticatedUser) {
    const additionalFields = projectContactAdditionalFields(
      conversation.tenantId,
      conversation.contact?.customFieldValues ?? [],
      current,
      { serializeType: (type) => type.toLowerCase() },
    );
    const linkedCustomer = conversation.contact?.customer as
      | (NonNullable<typeof conversation.contact.customer> & {
          customFieldValues?: Parameters<typeof projectContactAdditionalFields>[1];
        })
      | null;
    const customerFields =
      linkedCustomer?.tenantId === conversation.tenantId && !linkedCustomer.archivedAt
        ? projectContactAdditionalFields(
            conversation.tenantId,
            linkedCustomer.customFieldValues ?? [],
            current,
            { table: "CUSTOMERS", serializeType: (type) => type.toLowerCase() },
          )
        : {};
    return {
      id: conversation.id,
      tenantId: conversation.tenantId,
      contact_id: conversation.contactId,
      connection_id: conversation.connectionId,
      department_id: conversation.departmentId,
      assigned_membership_id: conversation.assignedMembershipId,
      assigned_membership_name_snapshot: conversation.assignedMembershipNameSnapshot,
      agent_id: conversation.assignedMembership?.user.id ?? null,
      status: serializeStatus(conversation.status),
      is_group: conversation.isGroup,
      created_at: conversation.createdAt,
      updated_at: conversation.updatedAt,
      last_message_at: conversation.lastMessageAt ?? conversation.updatedAt,
      protocolo: conversation.protocol,
      unreadCount: conversation.unreadCount,
      lastMessagePreview: conversation.lastMessagePreview,
      lastMessageType: conversation.messages?.[0]?.type.toLowerCase() ?? null,
      lastMessageDurationMs: conversation.messages?.[0]?.mediaDurationMs ?? null,
      inbox_archived_at: conversation.inboxArchivedAt,
      is_lead:
        !conversation.isGroup &&
        !conversation.assignedMembershipId &&
        conversation.status !== ConversationStatus.FECHADA &&
        !!conversation.lead &&
        ([LeadStatus.NEW, LeadStatus.QUEUED] as LeadStatus[]).includes(conversation.lead.status),
      originated_as_lead: Boolean(conversation.lead),
      contact: conversation.contact
        ? {
            id: conversation.contact.id,
            nome: conversation.contact.name,
            active: conversation.contact.active,
            telefone: conversation.contact.phone,
            avatar_url: conversation.isGroup
              ? conversation.groupImageUrl || conversation.contact.avatarUrl
              : conversation.contact.avatarUrl,
            customer_id: conversation.contact.customerId,
            email: conversation.contact.email,
            departamento:
              conversation.contact.customerDepartment?.tenantId === conversation.tenantId &&
              !conversation.contact.customerDepartment.archivedAt
                ? conversation.contact.customerDepartment.name
                : conversation.contact.contactDepartment?.tenantId === conversation.tenantId &&
                    !conversation.contact.contactDepartment.archivedAt
                  ? conversation.contact.contactDepartment.name
                  : conversation.contact.departmentName,
            customerDepartmentId:
              conversation.contact.customerDepartment?.tenantId === conversation.tenantId &&
              !conversation.contact.customerDepartment.archivedAt
                ? conversation.contact.customerDepartmentId
                : null,
            customerDepartment:
              conversation.contact.customerDepartment?.tenantId === conversation.tenantId &&
              !conversation.contact.customerDepartment.archivedAt
                ? {
                    id: conversation.contact.customerDepartment.id,
                    name: conversation.contact.customerDepartment.name,
                  }
                : null,
            contactDepartmentId:
              conversation.contact.customerDepartment?.tenantId === conversation.tenantId &&
              !conversation.contact.customerDepartment.archivedAt
                ? conversation.contact.customerDepartmentId
                : conversation.contact.contactDepartment?.tenantId === conversation.tenantId &&
                    !conversation.contact.contactDepartment.archivedAt
                  ? conversation.contact.contactDepartmentId
                  : null,
            contactDepartment:
              conversation.contact.customerDepartment?.tenantId === conversation.tenantId &&
              !conversation.contact.customerDepartment.archivedAt
                ? {
                    id: conversation.contact.customerDepartment.id,
                    nome: conversation.contact.customerDepartment.name,
                    cor: "#3B82F6",
                  }
                : conversation.contact.contactDepartment?.tenantId === conversation.tenantId &&
                    !conversation.contact.contactDepartment.archivedAt
                  ? {
                      id: conversation.contact.contactDepartment.id,
                      nome: conversation.contact.contactDepartment.name,
                      cor: conversation.contact.contactDepartment.color,
                    }
                  : null,
            contactProfile:
              conversation.contact.contactProfile?.tenantId === conversation.tenantId &&
              !conversation.contact.contactProfile.archivedAt
                ? {
                    id: conversation.contact.contactProfile.id,
                    nome: conversation.contact.contactProfile.name,
                    cor: conversation.contact.contactProfile.color,
                  }
                : null,
            nivel_gerencia: roleLabel(conversation.contact.companyRole),
            instancia: conversation.contact.instance,
            customer:
              conversation.contact.customer?.tenantId === conversation.tenantId &&
              !conversation.contact.customer.archivedAt
                ? {
                    id: conversation.contact.customer.id,
                    nome: conversation.contact.customer.name,
                    email: conversation.contact.customer.email,
                    telefone: conversation.contact.customer.phone,
                    notas: conversation.contact.customer.notes,
                    contato_responsavel: conversation.contact.customer.responsibleContactName,
                    cor: conversation.contact.customer.color,
                    ...customerFields,
                  }
                : null,
            tags: conversation.contact.tags.map((item) => ({
              id: item.tag.id,
              nome: item.tag.name,
              cor: item.tag.color,
            })),
            ...additionalFields,
            createdAt: conversation.contact.createdAt,
            updatedAt: conversation.contact.updatedAt,
          }
        : null,
      department: conversation.department
        ? {
            id: conversation.department.id,
            nome: conversation.department.name,
            cor: conversation.department.color,
            descricao: conversation.department.description,
          }
        : null,
      agent: conversation.assignedMembership
        ? {
            id: conversation.assignedMembership.user.id,
            membershipId: conversation.assignedMembership.id,
            nome: conversation.assignedMembership.presentationName?.trim(),
            email: conversation.assignedMembership.user.email,
          }
        : null,
      connection: conversation.connection
        ? {
            id: conversation.connection.id,
            name: conversation.connection.name,
            providerType: conversation.connection.providerType.toLowerCase(),
            status: conversation.connection.status.toLowerCase(),
            externalReference: conversation.connection.externalReference,
            timezone: conversation.connection.timezone,
            color: conversation.connection.color,
            logo_url: conversation.connection.logoUrl,
          }
        : null,
    };
  }
}

function chunk<T>(items: T[], size: number) {
  const batches: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    batches.push(items.slice(index, index + size));
  }
  return batches;
}

function pagination(query: ListConversationsQueryDto) {
  const page = Number(query.page ?? 1);
  const pageSize = Number(query.pageSize ?? 25);
  return { page, pageSize, skip: (page - 1) * pageSize };
}

function paginated<T>(items: T[], total: number, page: number, pageSize: number) {
  return { items, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

function orderBy(sort: "lastMessageAt" | "createdAt" | "status", direction: "asc" | "desc") {
  if (sort === "createdAt") return [{ createdAt: direction }];
  if (sort === "status") {
    return [
      { status: direction },
      { lastMessageAt: { sort: "desc" as const, nulls: "last" as const } },
      { updatedAt: "desc" as const },
    ];
  }
  // `lastMessageAt` comes from WhatsApp and is commonly precise only to seconds.
  // `updatedAt` preserves the actual server arrival order when messages share a timestamp.
  return [
    { lastMessageAt: { sort: direction, nulls: "last" as const } },
    { updatedAt: direction },
    { id: direction },
  ];
}

function tabWhere(
  tab: ListConversationsQueryDto["tab"],
  current: AuthenticatedUser,
): Prisma.ConversationWhereInput {
  return conversationQueueScope(tab);
}

function bulkStartableConversationWhere(): Prisma.ConversationWhereInput {
  return {
    OR: [conversationQueueScope("fila"), conversationQueueScope("leads")],
  };
}

function parseStatus(status: "aberta" | "em_andamento" | "aguardando" | "fechada") {
  const map = {
    aberta: ConversationStatus.ABERTA,
    em_andamento: ConversationStatus.EM_ANDAMENTO,
    aguardando: ConversationStatus.AGUARDANDO,
    fechada: ConversationStatus.FECHADA,
  };
  return map[status];
}

export function assertConversationStatusChange(
  current: ConversationStatus,
  target: ConversationStatus,
) {
  if (current === target) {
    throw new BadRequestException("A conversa já está neste status.");
  }
}

function serializeStatus(status: ConversationStatus) {
  const map: Record<ConversationStatus, "aberta" | "em_andamento" | "aguardando" | "fechada"> = {
    ABERTA: "aberta",
    EM_ANDAMENTO: "em_andamento",
    AGUARDANDO: "aguardando",
    FECHADA: "fechada",
  };
  return map[status];
}

export function assignmentSystemNote(
  before: {
    assignedMembershipId: string | null;
    protocol: string | null;
    status: ConversationStatus;
  },
  after: {
    assignedMembershipId: string | null;
    protocol: string | null;
    status: ConversationStatus;
  },
  targetName: string | null,
  passive: boolean,
) {
  if (!after.assignedMembershipId) return "Conversa movida para fila";
  if (!before.protocol && after.protocol) {
    return startSystemNote(after.protocol, passive ? "passivo" : "ativa");
  }
  if (!before.assignedMembershipId && targetName) return `Conversa retomada (${targetName})`;
  if (before.assignedMembershipId !== after.assignedMembershipId && targetName) {
    return `Conversa transferida para ${targetName}`;
  }
  if (before.status === ConversationStatus.AGUARDANDO) return "Conversa retomada";
  return "Responsável pela conversa atualizado";
}

function statusSystemNote(status: ConversationStatus) {
  const map: Record<ConversationStatus, string> = {
    ABERTA: "Conversa movida para fila",
    EM_ANDAMENTO: "Conversa retomada",
    AGUARDANDO: "Conversa movida para stand by",
    FECHADA: "Conversa encerrada",
  };
  return map[status];
}

function startSystemNote(protocol: string | null, origin: "passivo" | "ativa") {
  return `Atendimento iniciado (${origin})${protocol ? ` - protocolo: ${protocol}` : ""}`;
}

async function hasPassiveStartLog(
  tx: Prisma.TransactionClient,
  tenantId: string,
  conversationId: string,
) {
  return Boolean(
    await tx.message.findFirst({
      where: {
        tenantId,
        conversationId,
        type: MessageType.SYSTEM,
        OR: [
          { content: { startsWith: "Nova conversa (passiva)", mode: "insensitive" } },
          { content: { startsWith: "Nova lead (passiva)", mode: "insensitive" } },
        ],
      },
      select: { id: true },
    }),
  );
}

function cleanNullable(value?: string | null) {
  if (value === undefined || value === null) return null;
  return value.trim() || null;
}

function uniqueValues(values: Array<string | null | undefined>) {
  return Array.from(new Set(values.map((value) => value?.trim()).filter(Boolean) as string[]));
}

function roleLabel(role: ConversationWithRelations["contact"]["companyRole"]) {
  const labels = {
    COLABORADOR: "Colaborador",
    SUPERVISOR: "Supervisor",
    GERENTE: "Gerente",
    DIRETORIA: "Diretoria",
  } as const;
  return role ? labels[role] : null;
}
