import { Inject, Injectable } from "@nestjs/common";
import {
  MessagingConnectionStatus,
  MessagingHistoryImportKind,
  MessagingHistoryImportStatus,
} from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
export type ImportConnection = {
  serviceEnabled?: boolean;
  id: string;
  tenantId: string;
  externalReference: string | null;
  status: MessagingConnectionStatus;
  importHistoryEnabled: boolean;
  importHistoryStartDate: Date | null;
  importGroupsEnabled: boolean;
  importGroupsStartDate: Date | null;
};

@Injectable()
export class MessagingHistoryImportProducer {
  constructor(@Inject(PrismaService) protected readonly prisma: PrismaService) {}
  async enqueueForConnection(connection: ImportConnection) {
    if (connection.status !== MessagingConnectionStatus.CONNECTED || !connection.externalReference)
      return;
    await Promise.all([
      this.requestImport(connection, MessagingHistoryImportKind.DIRECT, {
        enabled: connection.importHistoryEnabled,
        startDate: connection.importHistoryStartDate,
      }),
      this.requestImport(connection, MessagingHistoryImportKind.GROUP, {
        enabled: connection.importGroupsEnabled,
        startDate: connection.importGroupsStartDate,
      }),
    ]);
  }
  async retry(connectionId: string, kind?: MessagingHistoryImportKind) {
    const jobs = await this.prisma.messagingHistoryImport.findMany({
      where: { connectionId, ...(kind ? { kind } : {}) },
    });
    for (const job of jobs) {
      await this.prisma.messagingHistoryImport.update({
        where: { id: job.id },
        data: {
          status: MessagingHistoryImportStatus.PENDING,
          error: null,
          chatsProcessed: 0,
          messagesImported: 0,
          messagesSkipped: 0,
          startedAt: null,
          finishedAt: null,
        },
      });
      this.enqueue(job.id);
    }
  }
  private async requestImport(
    connection: ImportConnection,
    kind: MessagingHistoryImportKind,
    input: { enabled: boolean; startDate: Date | null },
  ) {
    if (!input.enabled || !input.startDate) return;
    const existing = await this.prisma.messagingHistoryImport.findUnique({
      where: { connectionId_kind: { connectionId: connection.id, kind } },
    });
    const shouldRestart =
      !existing ||
      existing.startDate.getTime() !== input.startDate.getTime() ||
      existing.status === MessagingHistoryImportStatus.FAILED ||
      existing.status === MessagingHistoryImportStatus.PARTIAL_FAILED;
    const job = await this.prisma.messagingHistoryImport.upsert({
      where: { connectionId_kind: { connectionId: connection.id, kind } },
      create: {
        tenantId: connection.tenantId,
        connectionId: connection.id,
        kind,
        startDate: input.startDate,
        status: MessagingHistoryImportStatus.PENDING,
      },
      update: shouldRestart
        ? {
            startDate: input.startDate,
            status: MessagingHistoryImportStatus.PENDING,
            chatsProcessed: 0,
            messagesImported: 0,
            messagesSkipped: 0,
            error: null,
            startedAt: null,
            finishedAt: null,
          }
        : {},
    });
    if (job.status === MessagingHistoryImportStatus.PENDING) this.enqueue(job.id);
  }
  protected enqueue(_jobId: string) {
    /* The independent owner polls durable requests. */
  }
}
