import { retakeAi, aiOwnsIncomingConversation } from "../ai/ai-control";
import {
  ExternalMessageIdentityPendingError,
  findExternalMessage,
} from "./external-message-identity";
import { BotFlowRuntime } from "../bot-flows/bot-flow-runtime.service";
import { loadCustomerTemplateFields } from "./customer-template-fields";
import { applyConversationRouting } from "../conversations/conversation-routing-runtime";
import { ConversationRoutingPresence } from "../conversations/conversation-routing-presence.service";
import { createLeadNotifications } from "../notifications/lead-notification.participant";
import { updateInboundContactProfilePicture } from "../directory/contact-enrichment.participant";
import { upsertDiscoveredContact } from "../directory/contact-discovery.participant";
import { Inject, Injectable, Logger, Optional } from "@nestjs/common";
import { lockMessagingServiceState, MessagingServicePausedError } from "./service-availability";
import {
  ConversationType,
  ConversationStatus,
  LeadStatus,
  MessageDirection,
  MessageMediaState,
  MessageType,
  MessageStatus,
  NotificationKind,
  Prisma,
} from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimePublisher } from "../realtime/realtime.publisher";
import { InboundMessageEvent, MessageEditEvent, MessageDeletionEvent } from "./messaging.contracts";
import {
  maxSizeBytes,
  MessagingMediaStorageService,
} from "./media/messaging-media-storage.service";
import { downloadRemoteMedia } from "./media/remote-media-downloader";
import { normalizeRemotePhoneCandidates } from "./messaging-identity";
import { EvolutionClient } from "./evolution/evolution.client";
import {
  evolutionStoredMessageId,
  evolutionStoredText,
} from "./evolution/evolution-webhook.translator";
import { MessagingOutboundService } from "./messaging-outbound.service";
import { selectAutomaticReply } from "./automatic-reply";
import { conversationQueueForNotification } from "../conversations/conversation-queue-scope";
import { groupConversationLockKey } from "../conversations/group-conversation-identity";
import { effectivePermissions } from "../auth/effective-permissions";
import { roleChatScopes } from "../auth/connection-access";
import { MESSAGE_CLOCK, type MessageClock, SYSTEM_MESSAGE_CLOCK } from "./message-clock";
import { retryTransientMediaAcquisition } from "./media/retry-media-acquisition";

@Injectable()
export class MessagingInboundService {
  private readonly logger = new Logger(MessagingInboundService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Optional()
    @Inject(MessagingMediaStorageService)
    private readonly mediaStorage?: MessagingMediaStorageService,
    @Optional() @Inject(RealtimePublisher) private readonly realtime?: RealtimePublisher,
    @Optional() @Inject(EvolutionClient) private readonly evolution?: EvolutionClient,
    @Optional()
    @Inject(MessagingOutboundService)
    private readonly outbound?: MessagingOutboundService,
    @Optional() @Inject(MESSAGE_CLOCK) private readonly messageClock?: MessageClock,
    @Optional()
    @Inject(ConversationRoutingPresence)
    private readonly routingPresence?: ConversationRoutingPresence,
    @Optional() @Inject(BotFlowRuntime) private readonly botFlows?: BotFlowRuntime,
  ) {}

  async process(
    event: InboundMessageEvent,
    options: {
      historical?: boolean;
      suppressAutomaticReply?: boolean;
      requireMediaReady?: boolean;
    } = {},
  ) {
    const historical = options.historical === true;
    const normalizedPhoneCandidates = uniqueNormalizedPhones([
      ...(event.metadata?.normalizedPhoneCandidates ?? []),
      event.sender.normalizedPhone,
      ...normalizeRemotePhoneCandidates(event.sender.phone),
    ]);
    const isGroup = event.conversationType === "GROUP";
    const groupContactIdentity = `group:${event.externalChatId}`;
    const canonicalPhone = isGroup ? groupContactIdentity : normalizedPhoneCandidates[0];

    const strictObjects: string[] = [];
    const acquireStrictMedia = async (
      ...args: Parameters<MessagingInboundService["downloadInboundMedia"]>
    ) => {
      const stored = await this.downloadInboundMedia(...args);
      if (stored) strictObjects.push(stored.objectKey);
      return stored;
    };
    let strictCallbackCompleted = false;
    const persistMessage = async (tx: Prisma.TransactionClient) => {
      if (!historical && !isGroup && !event.fromMe && this.routingPresence)
        await tx.$queryRaw(Prisma.sql`SELECT id FROM tenants WHERE id=${event.tenantId} FOR SHARE`);
      await lockMessagingServiceState(tx, event.tenantId, event.connectionId);
      const connection = await tx.messagingConnection.findFirst({
        where: { id: event.connectionId, tenantId: event.tenantId },
      });
      if (!connection) throw new Error("Messaging connection not found for tenant.");
      if (connection.serviceEnabled === false) throw new MessagingServicePausedError();
      // Persisted duplicates need no writes in admission; media acquires its own identity lock.
      if (!options.requireMediaReady && event.media) {
        const persisted = await findExternalMessage(tx, event, {
          where: this.duplicateWhere(event, connection),
        });
        if (persisted) return { message: persisted, duplicate: true };
      }
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${this.duplicateLockKey(
        event,
        connection,
      )}, 0))`;
      const groupDisplayName = isGroup
        ? await this.resolveGroupDisplayName(event, connection.externalReference)
        : null;

      const duplicateWhere = this.duplicateWhere(event, connection);
      const duplicate = await findExternalMessage(tx, event, {
        where: duplicateWhere,
      });
      if (duplicate) {
        const duplicateData = duplicate.interactiveData;
        const deletedForEveryone =
          duplicateData !== null &&
          typeof duplicateData === "object" &&
          !Array.isArray(duplicateData) &&
          duplicateData.deletedForEveryone === true;
        if (
          options.requireMediaReady &&
          !deletedForEveryone &&
          event.media &&
          ((options.requireMediaReady &&
            (!duplicate.mediaStorageKey || duplicate.mediaState !== MessageMediaState.READY)) ||
            duplicate.mediaState === MessageMediaState.FAILED ||
            duplicate.mediaState === MessageMediaState.PENDING)
        ) {
          const stored = await acquireStrictMedia(
            event,
            duplicate.conversationId,
            event.metadata?.providerInstanceName ?? connection.externalReference,
          ).catch((error) => {
            if (options.requireMediaReady) throw error;
            this.logger.warn({
              event: "messaging.media.duplicate_repair_failed",
              tenantId: event.tenantId,
              connectionId: event.connectionId,
              // Provider errors can contain URLs or response bodies; do not log them here.
            });
            return null;
          });
          if (!stored) {
            if (options.requireMediaReady)
              throw new Error("Mídia retida ainda não disponível para importação.");
            return { message: duplicate, duplicate: true };
          }
          const repaired = await tx.message.update({
            where: { id: duplicate.id },
            data: {
              mediaStorageKey: stored.objectKey,
              mediaMimeType: stored.mimeType,
              mediaFileName: stored.fileName,
              mediaSize: stored.sizeBytes,
              mediaChecksum: stored.checksum,
              mediaState: MessageMediaState.READY,
            },
          });
          strictCallbackCompleted = true;
          return { message: repaired, duplicate: true, mediaRepaired: true };
        }
        return { message: duplicate, duplicate: true };
      }

      const existingContact = await tx.contact.findFirst({
        where: {
          tenantId: event.tenantId,
          normalizedPhone: isGroup ? groupContactIdentity : { in: normalizedPhoneCandidates },
          archivedAt: null,
        },
        orderBy: { updatedAt: "desc" },
      });
      const directDisplayName =
        !isGroup && !event.fromMe
          ? meaningfulProviderContactName(event.metadata?.displayName ?? event.sender.displayName, [
              event.sender.phone,
              event.sender.normalizedPhone,
              event.externalChatId,
            ])
          : null;
      const contactNameUpdated = Boolean(
        existingContact &&
        directDisplayName &&
        isContactPhonePlaceholder(existingContact.name, [
          existingContact.phone,
          existingContact.normalizedPhone,
          event.externalChatId,
        ]),
      );
      const contact = await upsertDiscoveredContact(tx, {
        tenantId: event.tenantId,
        existingContact,
        isGroup,
        externalChatId: event.externalChatId,
        senderPhone: event.sender.phone,
        canonicalPhone,
        connectionId: connection.id,
        externalReference: connection.externalReference,
        groupDisplayName,
        directDisplayName,
        contactNameUpdated,
      });

      const initialConversationDepartmentId = historical ? (contact.departmentId ?? null) : null;

      const conversationResult = await this.findOrCreateConversation(
        tx,
        event,
        contact,
        groupDisplayName,
        historical,
        initialConversationDepartmentId,
      );
      let conversation = conversationResult.conversation;
      const botContext = {
        tenantId: event.tenantId,
        conversationId: conversation.id,
        connectionId: event.connectionId,
        createdConversation: conversationResult.created,
      };
      const aiManaged =
        !historical &&
        !event.fromMe &&
        contact.active !== false &&
        (await aiOwnsIncomingConversation(tx, event.tenantId, conversation.id, event.connectionId));
      const botAdmission = aiManaged
        ? { suppressAutomaticReply: true, advance: false }
        : !historical && !isGroup && !event.fromMe && contact.active !== false && this.botFlows
          ? await this.botFlows.prepare(tx, botContext)
          : { suppressAutomaticReply: false, advance: false };
      if (
        !historical &&
        !isGroup &&
        !event.fromMe &&
        this.routingPresence &&
        !aiManaged &&
        !botAdmission.advance
      ) {
        // upsertDiscoveredContact above holds the contact row until this commit.
        const routed = await applyConversationRouting(
          tx,
          event.tenantId,
          conversation.id,
          (tenantId, ids) => this.routingPresence!.onlineMembers(tenantId, ids),
          (this.messageClock ?? SYSTEM_MESSAGE_CLOCK).now(),
        );
        if (routed) conversation = routed;
      }
      const createdConversation = conversationResult.created;
      const preview = event.content ?? mediaPreview(event.type);
      const quoted = event.quotedProviderMessageId
        ? await findExternalMessage(tx, event, {
            where: {
              tenantId: event.tenantId,
              connectionId: event.connectionId,
              providerMessageId: event.quotedProviderMessageId,
            },
            select: { id: true },
          }).catch((error) => {
            if (error instanceof ExternalMessageIdentityPendingError) return null;
            throw error;
          })
        : null;
      if (isGroup && event.participantExternalId) {
        await tx.conversationParticipant.upsert({
          where: {
            tenantId_conversationId_externalParticipantId: {
              tenantId: event.tenantId,
              conversationId: conversation.id,
              externalParticipantId: event.participantExternalId,
            },
          },
          update: {
            phone: event.participantPhone,
            lid: event.participantLid,
            displayName: event.participantName,
            lastSeenAt: event.occurredAt,
            active: true,
          },
          create: {
            tenantId: event.tenantId,
            conversationId: conversation.id,
            externalParticipantId: event.participantExternalId,
            phone: event.participantPhone,
            lid: event.participantLid,
            displayName: event.participantName,
            firstSeenAt: event.occurredAt,
            lastSeenAt: event.occurredAt,
          },
        });
      }
      const downloadedMedia = options.requireMediaReady
        ? await acquireStrictMedia(
            event,
            conversation.id,
            event.metadata?.providerInstanceName ?? connection.externalReference,
          ).catch((error) => {
            if (options.requireMediaReady) throw error;
            this.logger.warn({
              event: "messaging.media.inbound_download_failed",
              tenantId: event.tenantId,
              connectionId: event.connectionId,
              externalIdentityOrigin: event.providerOriginConnectionId ?? event.connectionId,
              externalMessageId: event.externalMessageId,
              error: error instanceof Error ? error.message : "download failed",
            });
            return null;
          })
        : null;
      if (options.requireMediaReady && event.media && !downloadedMedia) {
        throw new Error("Mídia retida ainda não disponível para importação.");
      }
      const canClearPendingResponse =
        !historical && event.fromMe && conversation.connectionId === event.connectionId;
      if (!historical) {
        await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "conversations"
          WHERE id = ${conversation.id} AND "tenantId" = ${event.tenantId}
          FOR UPDATE`;
      }
      if (!historical && event.fromMe) await retakeAi(tx, event.tenantId, conversation.id, null);
      if (canClearPendingResponse) {
        conversation = await tx.conversation.findUniqueOrThrow({
          where: { tenantId_id: { tenantId: event.tenantId, id: conversation.id } },
        });
      }
      const latestTimelineRows = historical
        ? []
        : ((await tx.$queryRaw<Array<{ createdAt: Date }>>`
            SELECT "createdAt"
            FROM "messages"
            WHERE "tenantId" = ${event.tenantId}
              AND "conversationId" = ${conversation.id}
            ORDER BY "createdAt" DESC, id DESC
            LIMIT 1`) ?? []);
      const timelineAt = normalizeLiveTimelineTimestamp(
        event.occurredAt,
        latestTimelineRows[0]?.createdAt,
        historical,
      );
      const latestInboundMessage = canClearPendingResponse
        ? await tx.message.findFirst({
            where: {
              tenantId: event.tenantId,
              conversationId: conversation.id,
              direction: MessageDirection.INBOUND,
            },
            select: { createdAt: true },
            orderBy: { createdAt: "desc" },
          })
        : null;
      const clearsPendingResponse =
        !!latestInboundMessage && timelineAt > latestInboundMessage.createdAt;
      if (clearsPendingResponse) {
        await tx.message.updateMany({
          where: {
            tenantId: event.tenantId,
            conversationId: conversation.id,
            direction: MessageDirection.INBOUND,
            readAt: null,
            createdAt: { lt: timelineAt },
          },
          data: { readAt: timelineAt },
        });
      }
      const message = await tx.message.create({
        data: {
          tenantId: event.tenantId,
          conversationId: conversation.id,
          connectionId: event.connectionId,
          direction: event.fromMe ? MessageDirection.OUTBOUND : MessageDirection.INBOUND,
          type: event.type,
          status: event.fromMe ? MessageStatus.SENT : MessageStatus.CREATED,
          content: event.content ?? null,
          interactiveData:
            event.interactive || event.forwarded || event.sticker || event.linkPreview
              ? {
                  ...(event.interactive ?? {}),
                  ...(event.forwarded ? { forwarded: true } : {}),
                  ...(event.sticker ? { sticker: true } : {}),
                  ...(event.linkPreview ? { linkPreview: event.linkPreview } : {}),
                }
              : undefined,
          externalIdentityOrigin: event.providerOriginConnectionId ?? event.connectionId,
          externalMessageId: event.externalMessageId,
          providerMessageId: event.externalMessageId,
          providerChatId: event.externalChatId,
          providerParticipantId: event.participantExternalId ?? null,
          participantName: event.participantName ?? event.sender.displayName ?? null,
          participantPhone: event.participantPhone ?? null,
          participantLid: event.participantLid ?? null,
          quotedMessageId: quoted?.id ?? null,
          quotedProviderMessageId: event.quotedProviderMessageId ?? null,
          quotedContentPreview: event.quotedContentPreview ?? null,
          quotedMessageType: event.quotedMessageType ?? null,
          mediaStorageKey: downloadedMedia?.objectKey ?? null,
          mediaMimeType: downloadedMedia?.mimeType ?? event.media?.mimetype ?? null,
          mediaFileName: downloadedMedia?.fileName ?? event.media?.fileName ?? null,
          mediaSize: downloadedMedia?.sizeBytes ?? event.media?.sizeBytes ?? null,
          mediaCaption: event.content ?? null,
          mediaChecksum: downloadedMedia?.checksum ?? null,
          mediaSha256: event.media?.sha256 ?? downloadedMedia?.checksum ?? null,
          mediaDurationMs: event.media?.durationMs ?? null,
          mediaProviderUrl: event.media?.url ?? null,
          mediaState:
            !options.requireMediaReady && event.media
              ? MessageMediaState.PENDING
              : resolveInboundMediaState(event, downloadedMedia),
          providerStatus: event.fromMe ? "outbound_synced" : "inbound_received",
          createdAt: timelineAt,
        },
      });
      if (
        !historical &&
        !event.fromMe &&
        (createdConversation || conversation.status === ConversationStatus.FECHADA)
      ) {
        await tx.message.create({
          data: {
            tenantId: event.tenantId,
            conversationId: conversation.id,
            direction: MessageDirection.SYSTEM,
            type: MessageType.SYSTEM,
            content:
              createdConversation && !existingContact && !isGroup
                ? "Nova lead (passiva)"
                : "Nova conversa (passiva)",
            createdAt: new Date(timelineAt.getTime() - 1),
          },
        });
      }
      let botMessages: Array<{ id: string; content: string; createdAt: Date }> = [];
      if (botAdmission.advance && this.botFlows) {
        const advanced = await this.botFlows.advance(tx, {
          ...botContext,
          messageId: message.id,
          answer: event.content ?? "",
          now: (this.messageClock ?? SYSTEM_MESSAGE_CLOCK).now(),
        });
        if (advanced && "messages" in advanced) {
          botMessages = advanced.messages ?? [];
          const last = botMessages.at(-1);
          if (last)
            conversation = {
              ...conversation,
              lastMessageAt: last.createdAt,
              lastMessagePreview: truncatePreview(last.content),
            };
        }
        if ((advanced?.transferred || advanced?.failed) && this.routingPresence) {
          const routed = await applyConversationRouting(
            tx,
            event.tenantId,
            conversation.id,
            (tenantId, ids) => this.routingPresence!.onlineMembers(tenantId, ids),
            (this.messageClock ?? SYSTEM_MESSAGE_CLOCK).now(),
          );
          if (routed) conversation = routed;
          if (advanced.transferred)
            await tx.$executeRaw(
              Prisma.sql`UPDATE trixus_chat_bot.runs SET handoff_membership_id=${conversation.assignedMembershipId} WHERE tenant_id=${event.tenantId} AND conversation_id=${conversation.id}`,
            );
        }
      }
      const messageIsOlder =
        conversation.lastMessageAt instanceof Date && conversation.lastMessageAt > timelineAt;
      const updatedConversation = await tx.conversation.update({
        where: { tenantId_id: { tenantId: event.tenantId, id: conversation.id } },
        include: { lead: { select: { status: true } } },
        data: {
          unreadCount: clearsPendingResponse
            ? 0
            : event.fromMe || historical
              ? conversation.unreadCount
              : { increment: 1 },
          lastMessagePreview: messageIsOlder
            ? conversation.lastMessagePreview
            : truncatePreview(preview),
          lastMessageAt: messageIsOlder ? conversation.lastMessageAt : timelineAt,
          inboxArchivedAt: historical
            ? conversation.inboxArchivedAt
            : isGroup
              ? null
              : conversation.inboxArchivedAt,
          assignedMembershipId:
            !historical && conversation.status === ConversationStatus.FECHADA
              ? null
              : conversation.assignedMembershipId,
          status:
            !historical && conversation.status === ConversationStatus.FECHADA
              ? ConversationStatus.ABERTA
              : conversation.status,
          protocol:
            !historical && conversation.status === ConversationStatus.FECHADA
              ? null
              : conversation.protocol,
          closedAt:
            !historical && conversation.status === ConversationStatus.FECHADA
              ? null
              : conversation.closedAt,
        },
      });
      const lead =
        !historical && createdConversation && !existingContact && !isGroup && !event.fromMe
          ? await tx.lead.upsert({
              where: {
                tenantId_conversationId: {
                  tenantId: event.tenantId,
                  conversationId: conversation.id,
                },
              },
              update: {
                contactId: contact.id,
                departmentId: updatedConversation.departmentId,
                firstMessagePreview: truncatePreview(preview),
              },
              create: {
                tenantId: event.tenantId,
                contactId: contact.id,
                conversationId: conversation.id,
                departmentId: updatedConversation.departmentId,
                source: "WHATSAPP",
                status: LeadStatus.NEW,
                firstMessagePreview: truncatePreview(preview),
              },
            })
          : null;
      const notifications =
        !historical && createdConversation && lead
          ? await this.notifyLeadCreated(tx, {
              tenantId: event.tenantId,
              leadId: lead.id,
              conversationId: conversation.id,
              connectionId: updatedConversation.connectionId,
              departmentId: updatedConversation.departmentId,
              contactName: contact.name,
            })
          : [];
      if (!historical && !isGroup && event.fromMe && this.botFlows)
        await this.botFlows.stop(tx, event.tenantId, conversation.id);
      const automaticReplyAt = (this.messageClock ?? SYSTEM_MESSAGE_CLOCK).now();
      const automaticReply =
        historical ||
        options.suppressAutomaticReply ||
        botAdmission.suppressAutomaticReply ||
        contact.active === false
          ? null
          : selectAutomaticReply({
              createdConversation,
              isGroup,
              fromMe: event.fromMe,
              welcomeEnabled: connection.welcomeEnabled,
              welcomeTemplate: existingContact
                ? connection.welcomeExistingMessage
                : connection.welcomeNewMessage,
              absenceEnabled: connection.absenceEnabled,
              absenceTemplate: connection.absenceMessage,
              serviceHours: connection.serviceHours,
              timezone: connection.timezone,
              at: automaticReplyAt,
            });
      const replyCustomer =
        automaticReply && contact.customerId
          ? await tx.customer.findFirst({
              where: { id: contact.customerId, tenantId: event.tenantId, archivedAt: null },
              select: { id: true, tenantId: true, name: true, archivedAt: true },
            })
          : null;
      const reply = automaticReply
        ? {
            ...automaticReply,
            attachment:
              automaticReply.kind === "welcome"
                ? storedAutomaticAttachment(
                    existingContact
                      ? connection.welcomeExistingAttachment
                      : connection.welcomeNewAttachment,
                  )
                : storedAutomaticAttachment(connection.absenceAttachment),
            contactExisting: Boolean(existingContact),
            effectiveAt: automaticReplyAt,
            contact,
            timezone: connection.timezone,
            departmentName: contact.customerDepartmentId
              ? ((
                  await tx.customerDepartment.findFirst({
                    where: {
                      id: contact.customerDepartmentId,
                      tenantId: event.tenantId,
                      archivedAt: null,
                    },
                    select: { name: true },
                  })
                )?.name ?? null)
              : contact.contactDepartmentId
                ? ((
                    await tx.contactDepartment.findFirst({
                      where: {
                        id: contact.contactDepartmentId,
                        tenantId: event.tenantId,
                        archivedAt: null,
                      },
                      select: { name: true },
                    })
                  )?.name ??
                  contact.departmentName ??
                  null)
                : (contact.departmentName ?? null),
            customerName:
              replyCustomer?.tenantId === event.tenantId && !replyCustomer.archivedAt
                ? replyCustomer.name
                : null,
            customerReference: replyCustomer,
            profileName: contact.contactProfileId
              ? ((
                  await tx.contactProfile.findFirst({
                    where: {
                      id: contact.contactProfileId,
                      tenantId: event.tenantId,
                      archivedAt: null,
                    },
                    select: { name: true },
                  })
                )?.name ?? null)
              : null,
          }
        : null;
      const tagNotification =
        createdConversation && !event.fromMe
          ? (await tx.contactTag.count({
              where: {
                tenantId: event.tenantId,
                contactId: contact.id,
                tag: {
                  active: true,
                  archivedAt: null,
                  notifyOnNewConversation: true,
                },
              },
            })) > 0
          : false;
      strictCallbackCompleted = true;
      return {
        message,
        duplicate: false,
        contactId: contact.id,
        conversationId: conversation.id,
        providerInstanceName: event.metadata?.providerInstanceName ?? connection.externalReference,
        createdConversation,
        leadId: lead?.id ?? null,
        notificationQueue: conversationQueueForNotification({
          status: updatedConversation.status,
          assignedMembershipId: updatedConversation.assignedMembershipId,
          leadStatus: lead?.status ?? updatedConversation.lead?.status,
        }),
        tagNotification,
        notifications,
        unreadCount: updatedConversation.unreadCount,
        clearsPendingResponse,
        automaticReply: reply,
        botMessageIds: botMessages.map((item) => item.id),
        contactNameUpdated,
      };
    };
    let result = await this.prisma
      .$transaction(persistMessage, options.requireMediaReady ? { timeout: 120000 } : undefined)
      .catch(async (error: unknown) => {
        if (!strictCallbackCompleted)
          await this.cleanupUnreferencedMedia(event.tenantId, strictObjects);
        throw error;
      });

    let persistedMediaRepaired = false;
    if (!options.requireMediaReady && event.media) {
      try {
        const repaired = await this.acquirePersistedMedia(event, result.message.id);
        if (repaired) {
          result = { ...result, message: repaired.message };
          persistedMediaRepaired = result.duplicate && repaired.repaired;
        }
      } catch {
        // Preserve the committed message and its notifications when acquisition fails.
        this.logger.warn({
          event: "messaging.media.persisted_acquisition_failed",
          tenantId: event.tenantId,
          connectionId: event.connectionId,
        });
        try {
          const persisted = await this.prisma.message.findFirst({
            where: { tenantId: event.tenantId, id: result.message.id },
          });
          if (persisted) result = { ...result, message: persisted };
        } catch {
          /* Preserve initial notifications even when reloading media state fails. */
        }
      }
    }

    if (persistedMediaRepaired || ("mediaRepaired" in result && result.mediaRepaired)) {
      this.realtime?.publishConversationUpdated({
        tenantId: event.tenantId,
        conversationId: result.message.conversationId,
        reason: "message.media_ready",
      });
    }
    const profilePictureUpdated = await this.syncContactProfilePicture(event, result).catch(
      (error) => {
        this.logger.warn({
          event: "messaging.contact.profile_picture_sync_failed",
          tenantId: event.tenantId,
          connectionId: event.connectionId,
          externalChatId: event.externalChatId,
          error: error instanceof Error ? error.message : "profile picture sync failed",
        });
        return false;
      },
    );

    this.logger.log({
      event: "messaging.inbound.processed",
      tenantId: event.tenantId,
      messageId: result.message.id,
      connectionId: event.connectionId,
      externalMessageId: event.externalMessageId,
      eventType: event.type,
      duplicate: result.duplicate,
      resolutionResult: result.duplicate ? "ignored_duplicate" : "persisted",
    });
    if (!result.duplicate && !historical) {
      this.realtime?.publishMessageCreated({
        tenantId: event.tenantId,
        conversationId: result.message.conversationId,
        contactId: result.contactId,
        connectionId: event.connectionId,
        message: {
          id: result.message.id,
          direction:
            result.message.direction?.toLowerCase() ?? (event.fromMe ? "outbound" : "inbound"),
          status: result.message.status?.toLowerCase() ?? (event.fromMe ? "sent" : "created"),
          createdAt: result.message.createdAt ?? event.occurredAt,
        },
      });
      this.realtime?.publishConversationUpdated({
        tenantId: event.tenantId,
        conversationId: result.message.conversationId,
        reason: event.fromMe
          ? "outbound.synced"
          : result.createdConversation
            ? "inbound.created"
            : "inbound.updated",
        notificationQueue: result.notificationQueue,
        tagNotification: result.createdConversation && result.tagNotification,
      });
      if ((profilePictureUpdated || result.contactNameUpdated) && result.contactId) {
        this.realtime?.publishContactUpdated({
          tenantId: event.tenantId,
          contactId: result.contactId,
        });
      }
      if (result.leadId) {
        this.realtime?.publishLeadCreated({
          tenantId: event.tenantId,
          leadId: result.leadId,
          conversationId: result.conversationId,
        });
      }
      for (const notification of result.notifications ?? []) {
        this.realtime?.publishNotificationCreated({
          tenantId: event.tenantId,
          notificationId: notification.id,
          membershipId: notification.membershipId,
          departmentId: notification.departmentId,
          connectionId: notification.connectionId,
          kind: notification.kind,
        });
      }
      if (!event.fromMe || result.clearsPendingResponse) {
        this.realtime?.publishUnreadUpdated({
          tenantId: event.tenantId,
          conversationId: result.message.conversationId,
          unreadCount: result.unreadCount ?? 0,
        });
      }
      if ("botMessageIds" in result && result.botMessageIds?.length && this.outbound) {
        try {
          await this.outbound.publishQueuedBotMessages(event.tenantId, result.botMessageIds);
        } catch {
          this.logger.warn({ event: "messaging.bot.realtime_pending", tenantId: event.tenantId });
        }
      }
      if (result.automaticReply && this.outbound) {
        try {
          const customFieldValues = await this.prisma.contactCustomFieldValue.findMany({
            where: {
              tenantId: event.tenantId,
              contactId: result.contactId!,
              field: { tenantId: event.tenantId, table: "CONTACTS", archivedAt: null },
            },
            include: {
              field: {
                select: { label: true, variableKey: true, type: true, mask: true },
              },
            },
          });
          const customerCustomFieldValues = await loadCustomerTemplateFields(
            this.prisma,
            event.tenantId,
            result.automaticReply.customerReference,
            true,
          );
          const templateContext = {
            contactName: result.automaticReply.contact.name,
            phone: result.automaticReply.contact.phone,
            email: result.automaticReply.contact.email,
            instance: result.providerInstanceName,
            department: result.automaticReply.departmentName,
            customer: result.automaticReply.customerName,
            profile: result.automaticReply.profileName,
            customerCustomFieldValues,
            customFieldValues: customFieldValues.map((item) => ({
              label: item.field.label,
              variableKey: item.field.variableKey,
              type: item.field.type,
              mask: item.field.mask,
              value: item.value,
            })),
            now: result.automaticReply.effectiveAt,
            timezone: result.automaticReply.timezone,
          };
          if (result.automaticReply.attachment) {
            await this.outbound.queueAutomatedMedia({
              tenantId: event.tenantId,
              conversationId: result.conversationId,
              connectionId: event.connectionId,
              externalChatId: event.externalChatId,
              content: result.automaticReply.template,
              templateContext,
              kind: result.automaticReply.kind,
              attachment: result.automaticReply.attachment,
            });
          } else {
            await this.outbound.queueAutomatedText({
              tenantId: event.tenantId,
              conversationId: result.conversationId,
              connectionId: event.connectionId,
              externalChatId: event.externalChatId,
              content: result.automaticReply.template,
              templateContext,
              kind: result.automaticReply.kind,
            });
          }
          this.logger.log({
            event: `messaging.${result.automaticReply.kind}.queued`,
            tenantId: event.tenantId,
            connectionId: event.connectionId,
            conversationId: result.conversationId,
            contactKind: result.automaticReply.contactExisting ? "existing" : "new",
          });
        } catch (error) {
          this.logger.error({
            event: `messaging.${result.automaticReply.kind}.queue_failed`,
            tenantId: event.tenantId,
            connectionId: event.connectionId,
            conversationId: result.conversationId,
            error: error instanceof Error ? error.message : "Automatic reply dispatch failed.",
          });
        }
      }
    }
    return result;
  }

  private async syncContactProfilePicture(
    event: InboundMessageEvent,
    result: {
      duplicate: boolean;
      contactId?: string | null;
      providerInstanceName?: string | null;
    },
  ) {
    if (result.duplicate || event.fromMe || event.conversationType === "GROUP") return false;
    if (!result.contactId || !result.providerInstanceName) return false;
    const avatarUrl = event.metadata?.profilePictureUrl;
    if (!avatarUrl) return false;

    const updated = await updateInboundContactProfilePicture(
      this.prisma,
      event.tenantId,
      result.contactId,
      avatarUrl,
    );
    return updated.count > 0;
  }

  async processEdit(event: MessageEditEvent, options: { preserveLatestPreview?: boolean } = {}) {
    const message = await findExternalMessage(this.prisma, event, {
      where: {
        tenantId: event.tenantId,
        connectionId: event.connectionId,
        providerMessageId: event.providerMessageId,
      },
      select: {
        id: true,
        conversationId: true,
        content: true,
        interactiveData: true,
        providerChatId: true,
        connection: { select: { externalReference: true } },
      },
    });
    if (!message) return { updated: false, reason: "MESSAGE_NOT_FOUND" };
    const content =
      event.content ??
      (await this.resolveProviderEditContent(event, {
        providerChatId: message.providerChatId,
        providerInstanceName: message.connection?.externalReference ?? null,
      }));
    if (!content) {
      this.logger.warn({
        event: "messaging.message_edit.content_unavailable",
        tenantId: event.tenantId,
        connectionId: event.connectionId,
        providerMessageId: event.providerMessageId,
        reason: "EDIT_CONTENT_UNAVAILABLE",
      });
      return { updated: false, reason: "EDIT_CONTENT_UNAVAILABLE" };
    }
    if (message.content === content) return { updated: false, reason: "UNCHANGED" };
    const metadata =
      message.interactiveData &&
      typeof message.interactiveData === "object" &&
      !Array.isArray(message.interactiveData)
        ? (message.interactiveData as Record<string, unknown>)
        : {};
    await this.prisma.message.update({
      where: { tenantId_id: { tenantId: event.tenantId, id: message.id } },
      data: {
        content,
        interactiveData: {
          ...metadata,
          originalContent:
            typeof metadata.originalContent === "string"
              ? metadata.originalContent
              : message.content,
          editedAt: event.occurredAt.toISOString(),
        },
        updatedAt: event.occurredAt,
      },
    });
    const latestMessage = options.preserveLatestPreview
      ? await this.prisma.message.findFirst({
          where: { tenantId: event.tenantId, conversationId: message.conversationId },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: { id: true },
        })
      : null;
    if (!options.preserveLatestPreview || latestMessage?.id === message.id) {
      await this.prisma.conversation.update({
        where: { tenantId_id: { tenantId: event.tenantId, id: message.conversationId } },
        data: {
          lastMessagePreview: truncatePreview(content),
          ...(!options.preserveLatestPreview ? { lastMessageAt: event.occurredAt } : {}),
        },
      });
    }
    this.realtime?.publishConversationUpdated({
      tenantId: event.tenantId,
      conversationId: message.conversationId,
      reason: "message.edited",
    });
    return { updated: true, messageId: message.id, conversationId: message.conversationId };
  }

  private async resolveProviderEditContent(
    event: MessageEditEvent,
    fallback: { providerChatId: string | null; providerInstanceName: string | null },
  ) {
    const instanceName = event.providerInstanceName ?? fallback.providerInstanceName;
    const remoteJid = event.remoteJid ?? fallback.providerChatId;
    if (!this.evolution || !instanceName || !remoteJid) return null;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const records = await this.evolution.findMessages({
          instanceName,
          remoteJid,
          page: 1,
          pageSize: 100,
        });
        const stored = records.find(
          (record) => evolutionStoredMessageId(record) === event.providerMessageId,
        );
        const content = stored ? evolutionStoredText(stored) : null;
        if (content) return content;
      } catch (error) {
        this.logger.warn({
          event: "messaging.message_edit.lookup_failed",
          tenantId: event.tenantId,
          connectionId: event.connectionId,
          providerMessageId: event.providerMessageId,
          attempt: attempt + 1,
          error: error instanceof Error ? error.message : "Provider lookup failed.",
        });
      }
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 150 * (attempt + 1)));
    }
    return null;
  }

  async processDeletion(event: MessageDeletionEvent) {
    const message = await findExternalMessage(this.prisma, event, {
      where: {
        tenantId: event.tenantId,
        connectionId: event.connectionId,
        providerMessageId: event.providerMessageId,
      },
      select: { id: true, conversationId: true, interactiveData: true },
    });
    if (!message) return { updated: false, reason: "MESSAGE_NOT_FOUND" };
    const meta =
      message.interactiveData &&
      typeof message.interactiveData === "object" &&
      !Array.isArray(message.interactiveData)
        ? (message.interactiveData as Record<string, unknown>)
        : {};
    await this.prisma.message.update({
      where: { tenantId_id: { tenantId: event.tenantId, id: message.id } },
      data: {
        interactiveData: {
          ...meta,
          deletedForEveryone: true,
          deletedAt: event.occurredAt.toISOString(),
        },
        updatedAt: event.occurredAt,
      },
    });
    this.realtime?.publishConversationUpdated({
      tenantId: event.tenantId,
      conversationId: message.conversationId,
      reason: "message.deleted",
    });
    return { updated: true, messageId: message.id, conversationId: message.conversationId };
  }

  private duplicateWhere(
    event: InboundMessageEvent,
    connection: { ownerExternalId: string | null; ownerPhoneNormalized: string | null },
  ): Prisma.MessageWhereInput {
    const providerIds: Prisma.MessageWhereInput[] = [
      { externalMessageId: event.externalMessageId },
      ...(event.fromMe ? [{ providerMessageId: event.externalMessageId }] : []),
    ];
    const ownerMatches: Prisma.MessagingConnectionWhereInput[] = [
      ...(connection.ownerPhoneNormalized
        ? [{ ownerPhoneNormalized: connection.ownerPhoneNormalized }]
        : []),
      ...(connection.ownerExternalId ? [{ ownerExternalId: connection.ownerExternalId }] : []),
    ];

    return {
      tenantId: event.tenantId,
      OR: [
        {
          connectionId: event.connectionId,
          OR: providerIds,
        },
        ...(ownerMatches.length
          ? [
              {
                connection: {
                  is: {
                    tenantId: event.tenantId,
                    OR: ownerMatches,
                  },
                },
                OR: providerIds,
              },
            ]
          : []),
      ],
    };
  }

  private duplicateLockKey(
    event: InboundMessageEvent,
    connection: { ownerExternalId: string | null; ownerPhoneNormalized: string | null },
  ) {
    const ownerPhone = connection.ownerPhoneNormalized?.replace(/\D/g, "");
    const ownerExternal = connection.ownerExternalId?.split("@", 1)[0]?.replace(/\D/g, "");
    const ownerIdentity = ownerPhone || ownerExternal || `connection:${event.connectionId}`;
    return `inbound-message:${event.tenantId}:${ownerIdentity}:${event.externalMessageId}`;
  }

  private async findOrCreateConversation(
    tx: Prisma.TransactionClient,
    event: InboundMessageEvent,
    contact: { id: string; departmentId?: string | null },
    groupDisplayName?: string | null,
    historical = false,
    initialDepartmentId: string | null = contact.departmentId ?? null,
  ) {
    if (event.conversationType === "GROUP") {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${groupConversationLockKey(
        {
          tenantId: event.tenantId,
          connectionId: event.connectionId,
          externalChatId: event.externalChatId,
        },
      )}, 0))`;
      const existing = await tx.conversation.findFirst({
        where: {
          tenantId: event.tenantId,
          connectionId: event.connectionId,
          externalChatId: event.externalChatId,
          conversationType: ConversationType.GROUP,
          archivedAt: null,
        },
        orderBy: [
          { lastMessageAt: { sort: "desc", nulls: "last" } },
          { createdAt: "desc" },
          { id: "asc" },
        ],
      });
      if (existing) {
        if (groupDisplayName && existing.groupName === "Grupo WhatsApp") {
          const updated = await tx.conversation.update({
            where: { tenantId_id: { tenantId: event.tenantId, id: existing.id } },
            data: { groupName: groupDisplayName },
          });
          return { conversation: updated, created: false };
        }
        return { conversation: existing, created: false };
      }

      const created = await tx.conversation.create({
        data: {
          tenantId: event.tenantId,
          contactId: contact.id,
          connectionId: event.connectionId,
          departmentId: initialDepartmentId,
          status: historical ? ConversationStatus.FECHADA : ConversationStatus.ABERTA,
          closedAt: historical ? event.occurredAt : null,
          isGroup: true,
          conversationType: ConversationType.GROUP,
          externalChatId: event.externalChatId,
          externalGroupId: event.externalChatId,
          groupName: groupDisplayName ?? "Grupo WhatsApp",
          unreadCount: 0,
          lastMessagePreview: null,
          lastMessageAt: null,
        },
      });
      return { conversation: created, created: true };
    }

    const existing = await tx.conversation.findFirst({
      where: {
        tenantId: event.tenantId,
        contactId: contact.id,
        connectionId: event.connectionId,
        archivedAt: null,
        ...(historical ? {} : { status: { not: ConversationStatus.FECHADA } }),
      },
      orderBy: [
        { lastMessageAt: { sort: "desc", nulls: "last" } },
        { createdAt: "desc" },
        { id: "asc" },
      ],
    });
    if (existing) return { conversation: existing, created: false };

    const created = await tx.conversation.create({
      data: {
        tenantId: event.tenantId,
        contactId: contact.id,
        connectionId: event.connectionId,
        conversationType: ConversationType.DIRECT,
        externalChatId: event.externalChatId,
        departmentId: initialDepartmentId,
        status: historical ? ConversationStatus.FECHADA : ConversationStatus.ABERTA,
        closedAt: historical ? event.occurredAt : null,
        unreadCount: 0,
        lastMessagePreview: null,
        lastMessageAt: null,
      },
    });
    return { conversation: created, created: true };
  }

  private async notifyLeadCreated(
    tx: Prisma.TransactionClient,
    input: {
      tenantId: string;
      leadId: string;
      conversationId: string;
      connectionId: string | null;
      departmentId: string | null;
      contactName: string;
    },
  ) {
    const candidates = await tx.tenantMembership.findMany({
      where: {
        tenantId: input.tenantId,
        status: "ACTIVE",
        user: { status: "ACTIVE" },
      },
      select: {
        id: true,
        role: {
          select: {
            key: true,
            metadata: true,
            permissions: { select: { permissionId: true } },
          },
        },
      },
    });
    const recipients = candidates
      .filter(({ role }) => {
        if (role.key === "tenant_admin") return true;
        if (!effectivePermissions(role).includes("conversations.read")) return false;
        if (!input.connectionId) return false;
        const scope = roleChatScopes(role).find((item) => item.connectionId === input.connectionId);
        if (!scope) return false;
        return (
          input.departmentId === null ||
          scope.allDepartments === true ||
          scope.departmentIds.includes(input.departmentId)
        );
      })
      .slice(0, 50);
    const uniqueRecipients = [...new Set(recipients.map((item) => item.id))];
    if (uniqueRecipients.length === 0) return [];

    return createLeadNotifications(tx, input, uniqueRecipients, truncatePreview(input.contactName));
  }

  private async resolveGroupDisplayName(
    event: InboundMessageEvent,
    providerConnectionRef?: string | null,
  ) {
    if (event.metadata?.displayName) return event.metadata.displayName;
    const instanceName = event.metadata?.providerInstanceName ?? providerConnectionRef;
    if (!this.evolution || !instanceName) return null;
    try {
      const info = await this.evolution.findGroupInfo({
        instanceName,
        groupJid: event.externalChatId,
      });
      return info?.subject ?? info?.name ?? null;
    } catch (error) {
      this.logger.warn({
        event: "messaging.group.name_lookup_failed",
        tenantId: event.tenantId,
        connectionId: event.connectionId,
        externalChatId: event.externalChatId,
        error: error instanceof Error ? error.message : "group lookup failed",
      });
      return null;
    }
  }

  private async cleanupUnreferencedMedia(tenantId: string, keys: string[]) {
    for (const mediaStorageKey of keys) {
      try {
        const referenced = await this.prisma.message.findFirst({
          where: { tenantId, mediaStorageKey },
          select: { id: true },
        });
        if (!referenced) await this.mediaStorage?.deleteObject(mediaStorageKey);
      } catch {
        // A failed commit response can be ambiguous: preserve bytes unless proven unreferenced.
      }
    }
  }

  private async acquirePersistedMedia(event: InboundMessageEvent, messageId: string) {
    const objects: string[] = [];
    let acquisitionAttempted = false;
    let callbackCompleted = false;
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          await lockMessagingServiceState(tx, event.tenantId, event.connectionId);
          const connection = await tx.messagingConnection.findFirst({
            where: {
              id: event.connectionId,
              tenantId: event.tenantId,
              archivedAt: null,
            },
          });
          if (!connection) return null;
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${this.duplicateLockKey(event, connection)}, 0))`;
          const original = await tx.message.findFirst({
            where: { tenantId: event.tenantId, id: messageId },
          });
          if (!original) return null;
          await tx.$queryRaw`SELECT id FROM "conversations" WHERE id = ${original.conversationId} AND "tenantId" = ${event.tenantId} FOR SHARE`;
          await tx.$queryRaw`SELECT id FROM "messages" WHERE id = ${messageId} AND "tenantId" = ${event.tenantId} FOR UPDATE`;
          const message = await tx.message.findFirst({
            where: { tenantId: event.tenantId, id: messageId },
          });
          const conversation = await tx.conversation.findFirst({
            where: {
              tenantId: event.tenantId,
              id: original.conversationId,
              archivedAt: null,
            },
          });
          const data = message?.interactiveData;
          if (
            !message ||
            !conversation ||
            message.connectionId !== event.connectionId ||
            conversation.connectionId !== event.connectionId ||
            message.type !== event.type ||
            message.direction !==
              (event.fromMe ? MessageDirection.OUTBOUND : MessageDirection.INBOUND) ||
            !(
              message.externalMessageId === event.externalMessageId ||
              (event.fromMe && message.providerMessageId === event.externalMessageId)
            ) ||
            (message.providerChatId && message.providerChatId !== event.externalChatId) ||
            (conversation.externalChatId && conversation.externalChatId !== event.externalChatId) ||
            (data &&
              typeof data === "object" &&
              !Array.isArray(data) &&
              data.deletedForEveryone === true)
          )
            return null;
          if (message.mediaStorageKey && message.mediaState === MessageMediaState.READY)
            return { message, repaired: false };
          acquisitionAttempted = true;
          const stored = await this.downloadInboundMedia(
            event,
            message.conversationId,
            event.metadata?.providerInstanceName ?? connection.externalReference,
          );
          if (!stored) return null;
          objects.push(stored.objectKey);
          const repaired = await tx.message.update({
            where: { tenantId_id: { tenantId: event.tenantId, id: messageId } },
            data: {
              mediaStorageKey: stored.objectKey,
              mediaMimeType: stored.mimeType,
              mediaFileName: stored.fileName,
              mediaSize: stored.sizeBytes,
              mediaChecksum: stored.checksum,
              mediaState: MessageMediaState.READY,
            },
          });
          callbackCompleted = true;
          return { message: repaired, repaired: true };
        },
        { timeout: 120000 },
      );
    } catch (error) {
      if (!callbackCompleted) await this.cleanupUnreferencedMedia(event.tenantId, objects);
      if (!callbackCompleted && acquisitionAttempted) {
        try {
          await this.prisma.message.updateMany({
            where: {
              tenantId: event.tenantId,
              id: messageId,
              mediaStorageKey: null,
              mediaState: {
                in: [MessageMediaState.PENDING, MessageMediaState.FAILED],
              },
            },
            data: { mediaState: MessageMediaState.FAILED },
          });
        } catch {
          /* Keep the recoverable message if the database is unavailable. */
        }
      }
      throw error;
    }
  }

  private async downloadInboundMedia(
    event: InboundMessageEvent,
    conversationId: string,
    providerConnectionRef?: string | null,
  ) {
    if (!this.mediaStorage || !event.media) return null;
    let body: Buffer | null = event.media.inlineBody ?? null;
    let mimeType = event.media.mimetype ?? null;
    let fileName = event.media.fileName ?? null;
    if (!body && this.evolution && providerConnectionRef && event.media.rawMessage) {
      const downloaded = await this.evolution.getBase64FromMediaMessage({
        instanceName: providerConnectionRef,
        message: event.media.rawMessage,
        maxBytes: maxSizeBytes(event.type),
      });
      body = downloaded.body;
      mimeType = mimeType ?? downloaded.mimeType ?? null;
      fileName = fileName ?? downloaded.fileName ?? null;
    } else if (!body && event.media.url?.startsWith("http")) {
      body = await retryTransientMediaAcquisition(() =>
        downloadRemoteMedia(event.media!.url!, { maxBytes: maxSizeBytes(event.type) }),
      );
    }
    if (!body) return null;
    return this.mediaStorage.storeDownloaded({
      tenantId: event.tenantId,
      conversationId,
      body,
      mimeType: mimeType ?? defaultMimeType(event.type),
      fileName,
      messageType: event.type,
    });
  }
}

function storedAutomaticAttachment(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const attachment = value as Record<string, unknown>;
  if (
    typeof attachment.fileName !== "string" ||
    typeof attachment.mimeType !== "string" ||
    typeof attachment.size !== "number" ||
    typeof attachment.dataUrl !== "string"
  ) {
    return null;
  }
  return {
    fileName: attachment.fileName,
    mimeType: attachment.mimeType,
    size: attachment.size,
    dataUrl: attachment.dataUrl,
  };
}

function resolveInboundMediaState(
  event: InboundMessageEvent,
  downloadedMedia: { objectKey: string } | null,
) {
  if (!event.media) return null;
  if (downloadedMedia?.objectKey) return MessageMediaState.READY;
  return event.media.url ? MessageMediaState.FAILED : MessageMediaState.PENDING;
}

function uniqueNormalizedPhones(values: Array<string | null | undefined>) {
  return [...new Set(values.filter((value): value is string => !!value))];
}

function meaningfulProviderContactName(
  value: string | null | undefined,
  identities: Array<string | null | undefined>,
) {
  const name = value?.trim();
  if (!name || isContactPhonePlaceholder(name, identities)) return null;
  return name;
}

function isContactPhonePlaceholder(name: string, identities: Array<string | null | undefined>) {
  const nameDigits = phoneIdentityDigits(name);
  if (!nameDigits) return false;
  return identities.some((identity) => {
    if (!identity) return false;
    try {
      return normalizeRemotePhoneCandidates(identity).some(
        (candidate) => phoneIdentityDigits(candidate) === nameDigits,
      );
    } catch {
      return phoneIdentityDigits(identity) === nameDigits;
    }
  });
}

function phoneIdentityDigits(value: string) {
  const local = value.split("@")[0]?.split(":")[0] ?? value;
  const digits = local.replace(/\D/g, "");
  return digits.length >= 10 ? digits : null;
}

function mediaPreview(type: InboundMessageEvent["type"]) {
  if (type === "IMAGE") return "[imagem]";
  if (type === "AUDIO" || type === "VOICE") return "[audio]";
  if (type === "VIDEO") return "[video]";
  if (type === "DOCUMENT") return "[documento]";
  return "";
}

export function normalizeLiveTimelineTimestamp(
  occurredAt: Date,
  latestCreatedAt: Date | string | undefined,
  historical: boolean,
) {
  if (historical || !latestCreatedAt) return occurredAt;
  const latest = latestCreatedAt instanceof Date ? latestCreatedAt : new Date(latestCreatedAt);
  if (!Number.isFinite(latest.getTime())) return occurredAt;
  const sameSecond =
    Math.floor(occurredAt.getTime() / 1_000) === Math.floor(latest.getTime() / 1_000);
  if (sameSecond && occurredAt <= latest) return new Date(latest.getTime() + 1);
  return occurredAt;
}

function defaultMimeType(type: InboundMessageEvent["type"]) {
  if (type === "IMAGE") return "image/jpeg";
  if (type === "AUDIO" || type === "VOICE") return "audio/ogg";
  if (type === "VIDEO") return "video/mp4";
  if (type === "DOCUMENT") return "application/octet-stream";
  return "application/octet-stream";
}

function truncatePreview(content: string) {
  return content.length > 500 ? `${content.slice(0, 497)}...` : content;
}
