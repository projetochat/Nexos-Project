import {
  historyRetentionAiExecutions,
  deleteHistoryRetentionAiExecutions,
} from "../ai/conversation-history-retention.participant";
import { detachTicketReferencesForHistoryRetention } from "../tickets/contact-reference.participant";
import { deleteContactAtSnapshot } from "../directory/contact-deletion.participant";
import {
  deleteContactCampaignRecipients,
  detachCampaignMessages,
} from "../campaigns/contact-reference.participant";
import {
  detachTicketRequesterContact,
  detachTicketConversations,
} from "../tickets/contact-reference.participant";
import { revokeContactPortalAccessesParticipant } from "../auth/provisioning/contact-portal-revocation.participant";
import { MESSAGING_MEDIA_CLEANUP_REQUESTED } from "../messaging/media-cleanup.contract";
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { CampaignRecipientStatus, OutboxEventStatus, Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import {
  changedDeletion,
  deletionSnapshot,
  type DeletionImpactPreview,
} from "../common/deletion-impact";
import { MessagingMediaStorageService } from "../messaging/media/messaging-media-storage.service";

export const DEFER_PURGE_MEDIA_CLEANUP = Symbol("DEFER_PURGE_MEDIA_CLEANUP");
class ContactDeleteChanged extends Error {}

type DatabaseClient = PrismaService | Prisma.TransactionClient;

type ConversationPurgeState = Awaited<
  ReturnType<ConversationPurgeService["loadConversationState"]>
>;
type ContactPurgeState = Awaited<ReturnType<ConversationPurgeService["loadContactState"]>>;

@Injectable()
export class ConversationPurgeService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(MessagingMediaStorageService)
    private readonly mediaStorage: MessagingMediaStorageService,
    @Optional() @Inject(DEFER_PURGE_MEDIA_CLEANUP) private readonly deferMediaCleanup = false,
  ) {}

  async conversationImpact(id: string, tenantId: string): Promise<DeletionImpactPreview> {
    return this.conversationImpactFromState(
      await this.loadConversationState(this.prisma, [id], tenantId),
    );
  }

  async purgeConversation(
    id: string,
    snapshotToken: string,
    tenantId: string,
    closedBefore?: Date,
    retentionDays?: number,
    actorMembershipId?: string,
  ) {
    const preview = await this.conversationImpact(id, tenantId);
    if (snapshotToken !== preview.snapshotToken) return changedDeletion(preview);
    if (preview.blockedReason) throw new BadRequestException(preview.blockedReason);

    const result = await this.prisma.$transaction(async (tx) => {
      if (retentionDays !== undefined) {
        const policy = await tx.$queryRaw<Array<{ tenant_id: string }>>(
          Prisma.sql`SELECT tenant_id FROM trixus_chat_workspace.history_retention WHERE tenant_id=${tenantId} AND enabled=true AND days=${retentionDays} FOR SHARE`,
        );
        if (!policy.length)
          throw new BadRequestException("A regra automática foi desativada ou alterada.");
      }
      if (closedBefore) {
        const eligible = await tx.$queryRaw<Array<{ id: string }>>(
          Prisma.sql`SELECT id FROM public.conversations WHERE "tenantId"=${tenantId} AND id=${id} AND status='FECHADA' AND "closedAt" < ${closedBefore} FOR UPDATE`,
        );
        if (!eligible.length)
          throw new BadRequestException("A conversa não está mais elegível para limpeza.");
      }
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM public.outbox_events WHERE "tenantId"=${tenantId} AND ("aggregateId"=${id} OR "aggregateId" IN(SELECT id FROM public.messages WHERE "tenantId"=${tenantId} AND "conversationId"=${id})) ORDER BY id FOR UPDATE`,
      );
      const state = await this.loadConversationState(tx, [id], tenantId);
      const current = this.conversationImpactFromState(state);
      if (snapshotToken !== current.snapshotToken)
        return { kind: "changed" as const, impact: current };
      if (current.blockedReason) throw new BadRequestException(current.blockedReason);
      if (closedBefore) {
        const aiExecutionIds = await historyRetentionAiExecutions(tx, tenantId, id);
        await detachTicketReferencesForHistoryRetention(tx, {
          tenantId,
          conversationIds: [id],
          aiExecutionIds,
          actorMembershipId,
        });
        await deleteHistoryRetentionAiExecutions(tx, tenantId, aiExecutionIds);
      }
      await this.purgeConversationsInTransaction(tx, state, tenantId);
      const cleanupEventId = await this.recordMediaCleanup(
        tx,
        tenantId,
        id,
        state.mediaStorageKeys,
      );
      return { kind: "deleted" as const, mediaStorageKeys: state.mediaStorageKeys, cleanupEventId };
    });
    if (result.kind === "changed") return changedDeletion(result.impact);
    const cleanup = await this.cleanupMedia(result.mediaStorageKeys);
    await this.completeMediaCleanup(result.cleanupEventId, cleanup);
    return { status: "deleted" as const, cleanup };
  }

  async contactImpact(id: string, tenantId: string): Promise<DeletionImpactPreview> {
    return this.contactImpactFromState(await this.loadContactState(this.prisma, id, tenantId));
  }

  async purgeContact(id: string, snapshotToken: string, tenantId: string) {
    const preview = await this.contactImpact(id, tenantId);
    if (snapshotToken !== preview.snapshotToken) return changedDeletion(preview);
    if (preview.blockedReason) throw new BadRequestException(preview.blockedReason);

    const result = await this.prisma
      .$transaction(
        async (tx) => {
          await tx.$queryRaw(
            Prisma.sql`SELECT id FROM contacts WHERE id=${id} AND "tenantId"=${tenantId} FOR UPDATE`,
          );
          const state = await this.loadContactState(tx, id, tenantId);
          const current = this.contactImpactFromState(state);
          if (snapshotToken !== current.snapshotToken)
            return { kind: "changed" as const, impact: current };
          if (current.blockedReason) throw new BadRequestException(current.blockedReason);

          const recipientIds = state.recipients.map((recipient) => recipient.id);
          if (recipientIds.length) {
            await tx.message.updateMany({
              where: { tenantId, campaignRecipientId: { in: recipientIds } },
              data: { campaignRecipientId: null },
            });
            await tx.outboxEvent.deleteMany({
              where: {
                tenantId,
                aggregateId: { in: recipientIds },
                status: { not: OutboxEventStatus.PROCESSING },
              },
            });
            await deleteContactCampaignRecipients(tx, tenantId, recipientIds);
          }
          await detachTicketRequesterContact(tx, tenantId, id);
          await this.revokeContactPortalAccesses(tx, id, tenantId);
          await this.purgeConversationsInTransaction(tx, state.conversations, tenantId);
          const deleted = await deleteContactAtSnapshot(tx, tenantId, id, state.contact.updatedAt);
          if (deleted.count !== 1) throw new ContactDeleteChanged();
          const cleanupEventId = await this.recordMediaCleanup(
            tx,
            tenantId,
            id,
            state.conversations.mediaStorageKeys,
          );
          return {
            kind: "deleted" as const,
            mediaStorageKeys: state.conversations.mediaStorageKeys,
            cleanupEventId,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      )
      .catch(async (error) => {
        if (
          error instanceof ContactDeleteChanged ||
          (error && typeof error === "object" && "code" in error && error.code === "P2034")
        )
          return { kind: "changed" as const, impact: await this.contactImpact(id, tenantId) };
        throw error;
      });
    if (result.kind === "changed") return changedDeletion(result.impact);
    const cleanup = await this.cleanupMedia(result.mediaStorageKeys);
    await this.completeMediaCleanup(result.cleanupEventId, cleanup);
    return { status: "deleted" as const, cleanup };
  }

  private async revokeContactPortalAccesses(
    tx: Prisma.TransactionClient,
    contactId: string,
    tenantId: string,
  ) {
    return revokeContactPortalAccessesParticipant(tx, contactId, tenantId);
  }

  private async contactImpactFromDatabase(db: DatabaseClient, id: string, tenantId: string) {
    return this.contactImpactFromState(await this.loadContactState(db, id, tenantId));
  }

  private async loadConversationState(db: DatabaseClient, ids: string[], tenantId: string) {
    const conversations = await db.conversation.findMany({
      where: { tenantId, id: { in: ids } },
      orderBy: { id: "asc" },
      select: {
        id: true,
        contactId: true,
        protocol: true,
        groupName: true,
        externalChatId: true,
        conversationType: true,
        status: true,
        updatedAt: true,
        messages: {
          orderBy: { id: "asc" },
          select: { id: true, mediaStorageKey: true, updatedAt: true },
        },
        contact: { select: { name: true, phone: true } },
        _count: { select: { participants: true, tickets: true } },
      },
    });
    if (conversations.length !== ids.length)
      throw new NotFoundException("Conversa não encontrada.");
    const messageIds = conversations.flatMap((conversation) =>
      conversation.messages.map((message) => message.id),
    );
    const aggregateIds = [...ids, ...messageIds];
    const outbox = aggregateIds.length
      ? await db.outboxEvent.findMany({
          where: { tenantId, aggregateId: { in: aggregateIds } },
          orderBy: { id: "asc" },
          select: { id: true, aggregateId: true, type: true, status: true, updatedAt: true },
        })
      : [];
    return {
      conversations,
      messageIds,
      outbox,
      mediaStorageKeys: [
        ...new Set(
          conversations.flatMap((conversation) =>
            conversation.messages.flatMap((message) =>
              message.mediaStorageKey ? [message.mediaStorageKey] : [],
            ),
          ),
        ),
      ],
    };
  }

  private conversationImpactFromState(state: ConversationPurgeState): DeletionImpactPreview {
    const first = state.conversations[0];
    const messages = state.conversations.reduce((total, item) => total + item.messages.length, 0);
    const participants = state.conversations.reduce(
      (total, item) => total + item._count.participants,
      0,
    );
    const tickets = state.conversations.reduce((total, item) => total + item._count.tickets, 0);
    const processingOutbox = state.outbox.filter(
      (item) => item.status === OutboxEventStatus.PROCESSING,
    );
    return {
      snapshotToken: deletionSnapshot({
        conversations: state.conversations.map((conversation) => ({
          id: conversation.id,
          updatedAt: conversation.updatedAt,
          messages: conversation.messages.map((message) => [message.id, message.updatedAt]),
          tickets: conversation._count.tickets,
          participants: conversation._count.participants,
        })),
        outbox: state.outbox.map((event) => [event.id, event.status, event.updatedAt]),
      }),
      title:
        first.conversationType === "GROUP"
          ? "Remover grupo localmente?"
          : "Excluir histórico da conversa?",
      prompt: "Revise tudo que será apagado permanentemente antes de confirmar.",
      record: {
        name: first.groupName ?? first.contact.name,
        identifiers: [
          { label: "Protocolo", value: first.protocol ?? "Sem protocolo" },
          { label: "Contato", value: first.contact.phone },
        ],
      },
      dependencies: [
        {
          id: "messages",
          label: "Mensagens e mídias",
          count: messages,
          operation: "delete",
          operationLabel: "Serão apagadas permanentemente",
        },
        {
          id: "participants",
          label: "Participantes",
          count: participants,
          operation: "delete",
          operationLabel: "Serão removidos do histórico local",
        },
        {
          id: "tickets",
          label: "Chamados",
          count: tickets,
          operation: "unlink",
          operationLabel: "Serão preservados sem vínculo com a conversa",
        },
        {
          id: "outbox",
          label: "Eventos pendentes",
          count: state.outbox.length,
          operation: "delete",
          operationLabel: "Eventos seguros serão cancelados e removidos",
        },
      ],
      consequences: [
        {
          id: "history",
          text: "O histórico e suas mídias não poderão ser recuperados.",
          irreversible: true,
        },
        {
          id: "tickets",
          text: "Chamados serão mantidos, porém sem abrir esta conversa.",
          irreversible: false,
        },
      ],
      confirmation: {
        level: "standard",
        confirmLabel: "Confirmar",
      },
      ...(processingOutbox.length
        ? {
            blockedReason:
              "Existe processamento de mensagens em andamento. Aguarde a conclusão antes de excluir.",
          }
        : {}),
    };
  }

  private async loadContactState(db: DatabaseClient, id: string, tenantId: string) {
    const contact = await db.contact.findFirst({
      where: { id, tenantId },
      select: {
        id: true,
        name: true,
        phone: true,
        normalizedPhone: true,
        updatedAt: true,
        tickets: { orderBy: { id: "asc" }, select: { id: true, updatedAt: true } },
        customFieldValues: {
          orderBy: { id: "asc" },
          select: { id: true, fieldId: true, value: true, updatedAt: true },
        },
        tags: { orderBy: { tagId: "asc" }, select: { tagId: true, createdAt: true } },
        messagingPreferences: { orderBy: { id: "asc" }, select: { id: true, updatedAt: true } },
        leads: { orderBy: { id: "asc" }, select: { id: true, updatedAt: true } },
        customerPortalAccesses: {
          orderBy: { id: "asc" },
          select: {
            id: true,
            active: true,
            updatedAt: true,
            invitations: {
              orderBy: { id: "asc" },
              select: { id: true, status: true, updatedAt: true },
            },
            sessions: {
              orderBy: { id: "asc" },
              select: { id: true, updatedAt: true, revokedAt: true },
            },
          },
        },
        managedCustomerDepartments: {
          orderBy: { id: "asc" },
          select: { id: true, updatedAt: true },
        },
        ticketApprovals: {
          orderBy: { id: "asc" },
          select: { id: true, status: true, requestedAt: true, decidedAt: true },
        },
        portalInvitations: {
          orderBy: { id: "asc" },
          select: { id: true, status: true, updatedAt: true },
        },
      },
    });
    if (!contact) throw new NotFoundException("Contato não encontrado.");
    const conversationIds = (
      await db.conversation.findMany({ where: { tenantId, contactId: id }, select: { id: true } })
    ).map((conversation) => conversation.id);
    const conversations = conversationIds.length
      ? await this.loadConversationState(db, conversationIds, tenantId)
      : { conversations: [], messageIds: [], outbox: [], mediaStorageKeys: [] };
    const [recipients, ticketCount, customFieldCount, tagCount, preferenceCount, leadCount] =
      await Promise.all([
        db.campaignRecipient.findMany({
          where: { tenantId, contactId: id },
          orderBy: { id: "asc" },
          select: { id: true, status: true, updatedAt: true },
        }),
        db.ticket.count({ where: { tenantId, requesterContactId: id } }),
        db.contactCustomFieldValue.count({ where: { tenantId, contactId: id } }),
        db.contactTag.count({ where: { tenantId, contactId: id } }),
        db.contactMessagingPreference.count({ where: { tenantId, contactId: id } }),
        db.lead.count({ where: { tenantId, contactId: id } }),
      ]);
    const recipientOutbox = recipients.length
      ? await db.outboxEvent.findMany({
          where: { tenantId, aggregateId: { in: recipients.map((recipient) => recipient.id) } },
          orderBy: { id: "asc" },
          select: { id: true, status: true, updatedAt: true },
        })
      : [];
    return {
      contact,
      conversations,
      recipients,
      recipientOutbox,
      ticketCount,
      customFieldCount,
      tagCount,
      preferenceCount,
      leadCount,
    };
  }

  private contactImpactFromState(state: ContactPurgeState): DeletionImpactPreview {
    const activeRecipientStatuses = new Set<CampaignRecipientStatus>([
      CampaignRecipientStatus.PENDING,
      CampaignRecipientStatus.QUEUED,
      CampaignRecipientStatus.PROCESSING,
    ]);
    const activeRecipients = state.recipients.filter((recipient) =>
      activeRecipientStatuses.has(recipient.status),
    );
    const processingOutbox = [...state.conversations.outbox, ...state.recipientOutbox].filter(
      (event) => event.status === OutboxEventStatus.PROCESSING,
    );
    const activeConversationCount = state.conversations.conversations.filter(
      (conversation) => conversation.status !== "FECHADA",
    ).length;
    const closedConversationCount = state.conversations.conversations.filter(
      (conversation) => conversation.status === "FECHADA",
    ).length;
    return {
      snapshotToken: deletionSnapshot({
        contact: [state.contact.id, state.contact.updatedAt],
        references: {
          tickets: state.contact.tickets,
          fields: state.contact.customFieldValues,
          tags: state.contact.tags,
          preferences: state.contact.messagingPreferences,
          leads: state.contact.leads,
          portal: state.contact.customerPortalAccesses,
          managedDepartments: state.contact.managedCustomerDepartments,
          approvals: state.contact.ticketApprovals,
          invitations: state.contact.portalInvitations,
        },
        conversations: state.conversations.conversations.map((conversation) => [
          conversation.id,
          conversation.updatedAt,
          conversation.messages.map((message) => [message.id, message.updatedAt]),
        ]),
        recipients: state.recipients.map((recipient) => [
          recipient.id,
          recipient.status,
          recipient.updatedAt,
        ]),
        conversationOutbox: state.conversations.outbox,
        recipientOutbox: state.recipientOutbox.map((event) => [
          event.id,
          event.status,
          event.updatedAt,
        ]),
        ticketCount: state.ticketCount,
        customFieldCount: state.customFieldCount,
        tagCount: state.tagCount,
        preferenceCount: state.preferenceCount,
        leadCount: state.leadCount,
      }),
      title: "Excluir Contato?",
      prompt: "Deseja realmente excluir este contato?",
      record: {
        name: state.contact.name,
        identifiers: [{ label: "WhatsApp", value: state.contact.phone }],
      },
      dependencies: [
        {
          id: "conversation-history",
          label: "Históricos de conversas",
          count: closedConversationCount,
          operation: "delete",
          operationLabel: "Serão apagadas permanentemente",
        },
        {
          id: "active-conversations",
          label: "Conversa ativa",
          count: activeConversationCount,
          operation: "delete",
          operationLabel: "Serão apagadas permanentemente",
        },
      ],
      consequences: [
        {
          id: "contact",
          text: "Ao excluir este contato, todos os históricos de conversas relacionados também serão excluídos.",
          irreversible: true,
        },
      ],
      confirmation: {
        level: "standard",
        confirmLabel: "Excluir",
      },
      ...(activeRecipients.length
        ? {
            blockedReason:
              "O contato possui campanha pendente ou em processamento. Cancele ou conclua o envio antes de excluir.",
          }
        : processingOutbox.length
          ? {
              blockedReason:
                "Existem operações em processamento para este contato. Aguarde a conclusão.",
            }
          : {}),
    };
  }

  private async purgeConversationsInTransaction(
    tx: Prisma.TransactionClient,
    state: ConversationPurgeState,
    tenantId: string,
  ) {
    const conversationIds = state.conversations.map((conversation) => conversation.id);
    if (!conversationIds.length) return;
    if (state.messageIds.length) {
      await detachCampaignMessages(tx, tenantId, state.messageIds);
    }
    await detachTicketConversations(tx, tenantId, conversationIds);
    await tx.outboxEvent.deleteMany({
      where: {
        tenantId,
        aggregateId: { in: [...conversationIds, ...state.messageIds] },
        status: { not: OutboxEventStatus.PROCESSING },
      },
    });
    const deleted = await tx.conversation.deleteMany({
      where: { tenantId, id: { in: conversationIds } },
    });
    if (deleted.count !== conversationIds.length) {
      throw new BadRequestException("As conversas mudaram durante a exclusão. Tente novamente.");
    }
  }

  private async recordMediaCleanup(
    tx: Prisma.TransactionClient,
    tenantId: string,
    aggregateId: string,
    objectKeys: string[],
  ) {
    if (!objectKeys.length) return null;
    const event = await tx.outboxEvent.create({
      data: {
        tenantId,
        aggregateId,
        type: MESSAGING_MEDIA_CLEANUP_REQUESTED,
        payload: { objectKeys: [...new Set(objectKeys)] },
      },
    });
    return event.id;
  }
  private async completeMediaCleanup(id: string | null, cleanup: string) {
    if (id && cleanup === "completed")
      await this.prisma.outboxEvent
        .update({
          where: { id },
          data: { status: OutboxEventStatus.PROCESSED, processedAt: new Date() },
        })
        .catch(() => undefined);
  }

  private async cleanupMedia(keys: string[]) {
    if (
      (this.deferMediaCleanup || process.env.TRIXUS_SERVICE_NAME === "chat-inactivity") &&
      keys.length
    )
      return "pending";
    const results = await Promise.allSettled(
      keys.map((key) => this.mediaStorage.deleteObject(key)),
    );
    return results.some((result) => result.status === "rejected") ? "pending" : "completed";
  }
}
