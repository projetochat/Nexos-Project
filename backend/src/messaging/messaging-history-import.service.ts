import {
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
  Optional,
} from "@nestjs/common";
import {
  ConversationStatus,
  MessagingConnectionStatus,
  MessagingHistoryImportKind,
  MessagingHistoryImportStatus,
  OutboxEventStatus,
  Prisma,
} from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimePublisher } from "../realtime/realtime.publisher";
import { EvolutionClient } from "./evolution/evolution.client";
import { EvolutionWebhookTranslator } from "./evolution/evolution-webhook.translator";
import { isGroupRemoteIdentity } from "./messaging-identity";
import { MessagingInboundService } from "./messaging-inbound.service";

import { DEFERRED_MESSAGING_EVENT } from "./messaging-retention.contract";
import {
  MessagingHistoryImportProducer,
  type ImportConnection,
} from "./messaging-history-import.producer";
import { MessagingServicePausedError } from "./service-availability";

class HistoryImportDeferredError extends Error {}

type ImportedConversation = {
  conversationId: string;
  createdByImport: boolean;
  lastAt: Date;
};

@Injectable()
export class MessagingHistoryImportService
  extends MessagingHistoryImportProducer
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(MessagingHistoryImportService.name);
  private readonly queued = new Set<string>();
  private readonly scheduled = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly running = new Map<string, Promise<void>>();
  private timer?: ReturnType<typeof setInterval>;
  private scanning?: Promise<void>;
  private stopping = false;

  constructor(
    @Inject(PrismaService) prisma: PrismaService,
    @Inject(EvolutionClient) private readonly evolution: EvolutionClient,
    @Inject(EvolutionWebhookTranslator) private readonly translator: EvolutionWebhookTranslator,
    @Inject(MessagingInboundService) private readonly inbound: MessagingInboundService,
    @Optional() @Inject(RealtimePublisher) private readonly realtime?: RealtimePublisher,
    @Optional() private readonly ownershipAdmission: () => boolean = () => true,
  ) {
    super(prisma);
  }

  private admitted() {
    try {
      return this.ownershipAdmission() === true;
    } catch {
      return false;
    }
  }

  async onModuleInit() {
    if (this.stopping || this.timer || !this.admitted()) return;
    if (!this.workerEnabled()) {
      this.logger.warn({
        event: "messaging.history_import.worker_disabled",
        reason: "TRIXUS_HISTORY_IMPORT_WORKER_ENABLED=false",
      });
      return;
    }
    const interrupted = await this.prisma.messagingHistoryImport.findMany({
      where: {
        isCurrent: true,
        status: {
          in: [MessagingHistoryImportStatus.PENDING, MessagingHistoryImportStatus.RUNNING],
        },
        connection: { archivedAt: null, status: MessagingConnectionStatus.CONNECTED },
      },
    });
    for (const job of interrupted) {
      if (job.status === MessagingHistoryImportStatus.RUNNING) {
        await this.prisma.messagingHistoryImport.update({
          where: {
            id: job.id,
            tenantId: job.tenantId,
            connectionId: job.connectionId,
            isCurrent: true,
          },
          data: {
            status: MessagingHistoryImportStatus.PENDING,
            error: "Importação retomada após reinício.",
          },
        });
      }
    }

    // Existing connected instances may have been configured before this
    // process started. Scheduling them here makes the feature deployable
    // without requiring the operator to disconnect and scan the QR code again.
    const eligibleConnections = await this.prisma.messagingConnection.findMany({
      where: {
        archivedAt: null,
        status: MessagingConnectionStatus.CONNECTED,
        externalReference: { not: null },
        OR: [
          { importHistoryEnabled: true, importHistoryStartDate: { not: null } },
          { importGroupsEnabled: true, importGroupsStartDate: { not: null } },
        ],
      },
      // Select only the data consumed by the history scheduler. Besides making
      // the bootstrap query cheaper, this prevents an unrelated optional
      // connection field from taking the entire API down while an environment
      // is between application deployment and its schema migration.
      select: {
        id: true,
        tenantId: true,
        externalReference: true,
        status: true,
        serviceEnabled: true,
        importHistoryEnabled: true,
        importHistoryStartDate: true,
        importGroupsEnabled: true,
        importGroupsStartDate: true,
      },
    });
    for (const connection of eligibleConnections) {
      await this.enqueueForConnection(connection);
    }
    for (const job of interrupted) this.enqueue(job.id);
    if (this.stopping || this.timer || !this.admitted()) return;
    this.timer = setInterval(() => this.schedulePending(), 5000);
    this.timer.unref();
  }

  async onModuleDestroy() {
    this.stopping = true;
    clearInterval(this.timer);
    for (const timeout of this.scheduled.values()) clearTimeout(timeout);
    this.scheduled.clear();
    await this.scanning;
    await Promise.all(this.running.values());
    this.queued.clear();
  }

  private schedulePending() {
    if (!this.workerEnabled() || this.stopping || this.scanning || !this.admitted()) return;
    this.scanning = this.resumePendingImports()
      .catch(() =>
        this.logger.warn("Importações pendentes aguardam uma nova tentativa de consulta."),
      )
      .finally(() => {
        this.scanning = undefined;
      });
  }

  private async resumePendingImports() {
    const jobs = await this.prisma.messagingHistoryImport.findMany({
      where: {
        isCurrent: true,
        status: MessagingHistoryImportStatus.PENDING,
        connection: {
          archivedAt: null,
          status: MessagingConnectionStatus.CONNECTED,
          serviceEnabled: true,
        },
      },
      select: { id: true },
    });
    for (const job of jobs) this.enqueue(job.id);
  }

  protected override enqueue(jobId: string) {
    if (!this.workerEnabled() || this.stopping || this.queued.has(jobId) || !this.admitted())
      return;
    this.queued.add(jobId);
    const timeout = setTimeout(() => {
      this.scheduled.delete(jobId);
      if (this.stopping || !this.admitted()) {
        this.queued.delete(jobId);
        return;
      }
      const task = this.run(jobId)
        .catch(async () => {
          // Includes failures before run's try block (e.g. schema unavailable).
          this.logger.warn({
            event: "messaging.history_import.start_failed",
            importId: jobId,
            message: "Importação aguarda consulta/armazenamento disponível.",
          });
          // run() owns durable state transitions with the captured tenant,
          // connection and current-request guards. An outer scheduling failure
          // must not reset a request that migration has already replaced.
        })
        .finally(() => {
          this.queued.delete(jobId);
          this.running.delete(jobId);
        });
      this.running.set(jobId, task);
    }, 250);
    timeout.unref();
    this.scheduled.set(jobId, timeout);
  }

  private async assertReadyForHistory(
    connection: { id: string; tenantId: string },
    jobId?: string,
  ) {
    if (jobId) {
      const job = await this.prisma.messagingHistoryImport.findUnique({
        where: { id: jobId },
        select: { isCurrent: true, connectionId: true, connection: { select: { id: true } } },
      });
      if (
        !job ||
        job.isCurrent === false ||
        (job.connectionId ?? job.connection?.id) !== connection.id
      )
        throw new HistoryImportSupersededError();
    }
    const current = await this.prisma.messagingConnection.findFirst({
      where: {
        id: connection.id,
        tenantId: connection.tenantId,
        archivedAt: null,
        serviceEnabled: true,
      },
      select: { id: true },
    });
    const pending =
      current &&
      (await this.prisma.outboxEvent.findFirst({
        where: {
          tenantId: connection.tenantId,
          type: DEFERRED_MESSAGING_EVENT,
          aggregateId: { startsWith: connection.id + ":" },
          status: OutboxEventStatus.PENDING,
        },
        select: { id: true },
      }));
    if (!current || pending)
      throw new HistoryImportDeferredError(
        "Importação aguarda atendimento ativo e mensagens retidas processadas.",
      );
  }

  private async run(jobId: string) {
    if (!this.workerEnabled()) return;
    const job = await this.prisma.messagingHistoryImport.findUnique({
      where: { id: jobId },
      include: { connection: true },
    });
    if (!job || job.isCurrent === false || job.status === MessagingHistoryImportStatus.COMPLETED)
      return;
    const connection = job.connection;
    if (
      connection.archivedAt ||
      connection.serviceEnabled === false ||
      connection.status !== MessagingConnectionStatus.CONNECTED ||
      !connection.externalReference
    )
      return;

    try {
      await this.assertReadyForHistory(connection, job.id);
    } catch (error) {
      if (
        error instanceof HistoryImportDeferredError ||
        error instanceof HistoryImportSupersededError
      )
        return;
      throw error;
    }
    await this.prisma.messagingHistoryImport.update({
      where: {
        id: job.id,
        tenantId: job.tenantId,
        connectionId: job.connectionId ?? ("connection" in job ? job.connection?.id : undefined),
        isCurrent: true,
      },
      data: {
        status: MessagingHistoryImportStatus.RUNNING,
        error: null,
        startedAt: new Date(),
        finishedAt: null,
        chatsProcessed: 0,
        messagesImported: 0,
        messagesSkipped: 0,
      },
    });

    let chatsProcessed = 0;
    let messagesImported = 0;
    let messagesSkipped = 0;
    let failedChats = 0;
    const conversations = new Map<string, ImportedConversation>();
    try {
      const chats = await this.fetchAllChats(connection.externalReference);
      const chatIds = unique(
        chats
          .map((chat) => chatRemoteJid(chat))
          .filter((chatId): chatId is string => Boolean(chatId))
          .filter((chatId) =>
            job.kind === MessagingHistoryImportKind.GROUP
              ? isGroupRemoteIdentity(chatId)
              : !isGroupRemoteIdentity(chatId),
          ),
      );
      for (const chatId of chatIds) {
        try {
          const records = await this.fetchAllMessages(connection.externalReference, chatId);
          const ordered = records
            .map((record) => ({ record, at: recordTimestamp(record) }))
            .filter((item) => item.at && item.at >= job.startDate)
            .sort((left, right) => left.at!.getTime() - right.at!.getTime());
          for (const item of ordered) {
            const translation = this.translateStoredMessage(item.record, connection);
            if (translation.kind !== "inbound") {
              messagesSkipped += 1;
              continue;
            }
            if (
              (job.kind === MessagingHistoryImportKind.GROUP) !==
              (translation.event.conversationType === "GROUP")
            ) {
              messagesSkipped += 1;
              continue;
            }
            if (translation.event.occurredAt < job.startDate) {
              messagesSkipped += 1;
              continue;
            }
            await this.assertReadyForHistory(connection, job.id);
            const stored = await this.inbound.process(translation.event, { historical: true });
            const conversationId = stored.message.conversationId ?? stored.conversationId;
            if (!conversationId) {
              messagesSkipped += 1;
              continue;
            }
            conversations.set(conversationId, {
              conversationId,
              createdByImport:
                (conversations.get(conversationId)?.createdByImport ?? false) ||
                stored.createdConversation === true,
              lastAt: translation.event.occurredAt,
            });
            if (stored.duplicate) {
              messagesSkipped += 1;
              continue;
            }
            messagesImported += 1;
          }
          chatsProcessed += 1;
          await this.persistProgress(job, chatsProcessed, messagesImported, messagesSkipped);
        } catch (error) {
          if (
            error instanceof HistoryImportDeferredError ||
            error instanceof MessagingServicePausedError
          )
            throw error;
          failedChats += 1;
          chatsProcessed += 1;
          this.logger.warn({
            event: "messaging.history_import.chat_failed",
            importId: job.id,
            tenantId: job.tenantId,
            connectionId: connection.id,
            chatId: sanitizeChatId(chatId),
            error: error instanceof Error ? error.message : "Falha ao importar conversa.",
          });
          await this.persistProgress(job, chatsProcessed, messagesImported, messagesSkipped);
        }
      }

      await this.assertReadyForHistory(connection, job.id);
      await this.finalizeConversations(job, conversations);
      await this.prisma.messagingHistoryImport.update({
        where: {
          id: job.id,
          tenantId: job.tenantId,
          connectionId: job.connectionId ?? ("connection" in job ? job.connection?.id : undefined),
          isCurrent: true,
        },
        data: {
          status:
            failedChats > 0
              ? MessagingHistoryImportStatus.PARTIAL_FAILED
              : MessagingHistoryImportStatus.COMPLETED,
          chatsProcessed,
          messagesImported,
          messagesSkipped,
          error:
            failedChats > 0
              ? String(failedChats) +
                " conversa(s) não puderam ser importadas. Tente novamente para concluir."
              : null,
          finishedAt: new Date(),
        },
      });
      for (const conversation of conversations.values()) {
        this.realtime?.publishConversationUpdated({
          tenantId: job.tenantId,
          conversationId: conversation.conversationId,
          reason: "history.imported",
        });
      }
      this.logger.log({
        event: "messaging.history_import.completed",
        importId: job.id,
        kind: job.kind,
        tenantId: job.tenantId,
        connectionId: connection.id,
        chatsProcessed,
        messagesImported,
        messagesSkipped,
        failedChats,
      });
    } catch (error) {
      if (error instanceof HistoryImportSupersededError) return;
      const deferred =
        error instanceof HistoryImportDeferredError || error instanceof MessagingServicePausedError;
      await this.prisma.messagingHistoryImport.update({
        where: {
          id: job.id,
          tenantId: job.tenantId,
          connectionId: job.connectionId ?? ("connection" in job ? job.connection?.id : undefined),
          isCurrent: true,
        },
        data: {
          status: deferred
            ? MessagingHistoryImportStatus.PENDING
            : MessagingHistoryImportStatus.FAILED,
          chatsProcessed,
          messagesImported,
          messagesSkipped,
          error: error instanceof Error ? error.message : "Não foi possível iniciar a importação.",
          finishedAt: deferred ? null : new Date(),
        },
      });
      if (deferred) return;
      this.logger.error({
        event: "messaging.history_import.failed",
        importId: job.id,
        kind: job.kind,
        tenantId: job.tenantId,
        connectionId: connection.id,
        error: error instanceof Error ? error.message : "Falha inesperada.",
      });
    }
  }

  protected workerEnabled() {
    return process.env.TRIXUS_HISTORY_IMPORT_WORKER_ENABLED !== "false";
  }

  private translateStoredMessage(record: Record<string, unknown>, connection: ImportConnection) {
    const data =
      record.data && typeof record.data === "object"
        ? (record.data as Record<string, unknown>)
        : record;
    return this.translator.translate(
      { event: "MESSAGES_UPSERT", instance: connection.externalReference ?? undefined, data },
      { tenantId: connection.tenantId, id: connection.id },
    );
  }

  private async finalizeConversations(
    job: {
      id: string;
      tenantId: string;
      kind: MessagingHistoryImportKind;
      connectionId?: string;
      connection?: { id: string };
    },
    conversations: Map<string, ImportedConversation>,
  ) {
    const connectionId = job.connectionId ?? job.connection?.id;
    if (!connectionId) throw new HistoryImportSupersededError();
    for (const imported of conversations.values()) {
      if (!imported.createdByImport) continue;
      await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw(Prisma.sql`SELECT id FROM tenants WHERE id=${job.tenantId} FOR SHARE`);
        await tx.$queryRaw(
          Prisma.sql`SELECT id FROM messaging_connections WHERE id=${connectionId} AND "tenantId"=${job.tenantId} FOR SHARE`,
        );
        const current = await tx.messagingHistoryImport.findUnique({ where: { id: job.id } });
        if (!current || current.isCurrent === false || current.connectionId !== connectionId)
          throw new HistoryImportSupersededError();
        // Lock and recheck lifecycle after admission; never close a conversation
        // an attendant has assumed while history was being fetched.
        await tx.$queryRaw(
          Prisma.sql`SELECT id FROM conversations WHERE id=${imported.conversationId} AND "tenantId"=${job.tenantId} FOR UPDATE`,
        );
        const conversation = await tx.conversation.findFirst({
          where: {
            tenantId: job.tenantId,
            id: imported.conversationId,
            connectionId,
            assignedMembershipId: null,
            protocol: null,
          },
          select: { id: true },
        });
        if (!conversation) return;
        await tx.conversation.update({
          where: { tenantId_id: { tenantId: job.tenantId, id: conversation.id } },
          data: {
            status: ConversationStatus.FECHADA,
            closedAt: imported.lastAt,
            assignedMembershipId: null,
            protocol: null,
            unreadCount: 0,
            inboxArchivedAt: null,
          },
        });
        await tx.lead.deleteMany({
          where: { tenantId: job.tenantId, conversationId: conversation.id },
        });
      });
    }
  }

  private async persistProgress(
    job: { id: string; tenantId: string; connectionId?: string; connection?: { id: string } },
    chatsProcessed: number,
    messagesImported: number,
    messagesSkipped: number,
  ) {
    await this.prisma.messagingHistoryImport.update({
      where: {
        id: job.id,
        tenantId: job.tenantId,
        connectionId: job.connectionId ?? job.connection?.id,
        isCurrent: true,
      },
      data: { chatsProcessed, messagesImported, messagesSkipped },
    });
  }

  private async fetchAllChats(instanceName: string) {
    const records: Record<string, unknown>[] = [];
    for (let page = 1; page <= MAX_CHAT_PAGES; page += 1) {
      const current = await this.evolution.findChats({
        instanceName,
        page,
        pageSize: PROVIDER_PAGE_SIZE,
      });
      records.push(...current);
      if (current.length < PROVIDER_PAGE_SIZE) break;
    }
    return records;
  }

  private async fetchAllMessages(instanceName: string, remoteJid: string) {
    const records: Record<string, unknown>[] = [];
    const seen = new Set<string>();
    for (let page = 1; page <= MAX_MESSAGE_PAGES; page += 1) {
      const current = await this.evolution.findMessages({
        instanceName,
        remoteJid,
        page,
        pageSize: PROVIDER_PAGE_SIZE,
      });
      const uniquePage = current.filter((record) => {
        const id = messageExternalId(record);
        const key = id ? remoteJid + ":" + id : JSON.stringify(record);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      records.push(...uniquePage);
      if (current.length < PROVIDER_PAGE_SIZE || uniquePage.length === 0) break;
    }
    return records;
  }
}

const PROVIDER_PAGE_SIZE = 100;
const MAX_CHAT_PAGES = 500;
const MAX_MESSAGE_PAGES = 1_000;

function unique(values: string[]) {
  return [...new Set(values)];
}
function chatRemoteJid(record: Record<string, unknown>): string | null {
  const direct =
    stringAt(record, ["remoteJid"]) ?? stringAt(record, ["id"]) ?? stringAt(record, ["jid"]);
  if (direct?.includes("@")) return direct;
  return (
    stringAt(record, ["key", "remoteJid"]) ?? stringAt(record, ["data", "key", "remoteJid"]) ?? null
  );
}
function messageExternalId(record: Record<string, unknown>) {
  return (
    stringAt(record, ["key", "id"]) ??
    stringAt(record, ["data", "key", "id"]) ??
    stringAt(record, ["id"]) ??
    null
  );
}
function recordTimestamp(record: Record<string, unknown>) {
  const value =
    valueAt(record, ["messageTimestamp"]) ??
    valueAt(record, ["timestamp"]) ??
    valueAt(record, ["data", "messageTimestamp"]) ??
    valueAt(record, ["data", "timestamp"]);
  if (typeof value === "number") return new Date(value < 10_000_000_000 ? value * 1_000 : value);
  if (typeof value === "string") {
    const asNumber = Number(value);
    if (Number.isFinite(asNumber) && asNumber > 0)
      return new Date(asNumber < 10_000_000_000 ? asNumber * 1_000 : asNumber);
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}
function valueAt(value: unknown, path: string[]) {
  let current = value;
  for (const key of path) {
    if (!current || typeof current !== "object") return null;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}
function stringAt(value: unknown, path: string[]) {
  const result = valueAt(value, path);
  return typeof result === "string" && result.trim() ? result : null;
}
function sanitizeChatId(value: string) {
  return value.length <= 20 ? value : value.slice(0, 8) + "…" + value.slice(-8);
}

class HistoryImportSupersededError extends Error {
  constructor() {
    super("Importação substituída ou transferida; o executor anterior foi interrompido.");
  }
}
