import { Inject, Injectable } from "@nestjs/common";
import {
  MessagingConnectionStatus,
  MessagingHistoryImportKind,
  MessagingHistoryImportStatus,
  Prisma,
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
      where: { connectionId, isCurrent: true, ...(kind ? { kind } : {}) },
    });
    for (const job of jobs) {
      const changed = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw(Prisma.sql`SELECT id FROM tenants WHERE id=${job.tenantId} FOR SHARE`);
        await tx.$queryRaw(
          Prisma.sql`SELECT id FROM messaging_connections WHERE id=${job.connectionId} AND "tenantId"=${job.tenantId} FOR UPDATE`,
        );
        return tx.messagingHistoryImport.updateMany({
          where: {
            id: job.id,
            tenantId: job.tenantId,
            connectionId: job.connectionId,
            isCurrent: true,
          },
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
      });
      if (changed.count === 1) this.enqueue(job.id);
    }
  }
  private async requestImport(
    connection: ImportConnection,
    kind: MessagingHistoryImportKind,
    input: { enabled: boolean; startDate: Date | null },
  ) {
    if (!input.enabled || !input.startDate) return;
    const job = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM tenants WHERE id=${connection.tenantId} FOR SHARE`,
      );
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM messaging_connections WHERE id=${connection.id} AND "tenantId"=${connection.tenantId} FOR UPDATE`,
      );
      const existing = await tx.messagingHistoryImport.findFirst({
        where: {
          tenantId: connection.tenantId,
          connectionId: connection.id,
          kind,
          isCurrent: true,
        },
      });
      const restart =
        !existing ||
        existing.startDate.getTime() !== input.startDate!.getTime() ||
        existing.status === MessagingHistoryImportStatus.FAILED ||
        existing.status === MessagingHistoryImportStatus.PARTIAL_FAILED;
      if (!restart) return existing!;
      if (existing) {
        // During expand/contract rollout, old producers still require the natural key.
        // Keep their record intact until every producer supports historical requests.
        const [capability] = await tx.$queryRaw<Array<{ ready: boolean }>>(
          Prisma.sql`SELECT pg_catalog.to_regclass('public.messaging_history_imports_connectionId_kind_key') IS NULL AS ready`,
        );
        if (!capability?.ready) return existing;
        await tx.messagingHistoryImport.update({
          where: { id: existing.id, tenantId: connection.tenantId, isCurrent: true },
          data: { isCurrent: false },
        });
      }
      return tx.messagingHistoryImport.create({
        data: {
          tenantId: connection.tenantId,
          connectionId: connection.id,
          kind,
          startDate: input.startDate!,
          status: MessagingHistoryImportStatus.PENDING,
          isCurrent: true,
        },
      });
    });
    if (job.status === MessagingHistoryImportStatus.PENDING) this.enqueue(job.id);
  }
  protected enqueue(_jobId: string) {
    /* The independent owner polls durable requests. */
  }
}
