import { Inject, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHmac, randomUUID } from "node:crypto";
import type { Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import type {
  ContactEnrichmentPort,
  DirectoryEventsPort,
  DirectoryAgendaPort,
} from "./directory-ports";
@Injectable()
export class DirectoryRemoteBridge
  implements ContactEnrichmentPort, DirectoryEventsPort, DirectoryAgendaPort
{
  private readonly logger = new Logger(DirectoryRemoteBridge.name);
  constructor(
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}
  private async request<T = unknown>(operation: string, payload: unknown): Promise<T> {
    const base = this.config.get<string>("TRIXUS_DIRECTORY_BRIDGE_URL"),
      secret = this.config.get<string>("TRIXUS_DIRECTORY_BRIDGE_SECRET");
    if (!base || !secret || secret.length < 32)
      throw new ServiceUnavailableException({ code: "DIRECTORY_BRIDGE_NOT_CONFIGURED" });
    const url = new URL(base);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw new ServiceUnavailableException({ code: "DIRECTORY_BRIDGE_INVALID_CONFIGURATION" });
    const body = JSON.stringify({ version: 1, operation, payload }),
      timestamp = String(Date.now()),
      nonce = randomUUID(),
      signature = createHmac("sha256", secret)
        .update(timestamp + "." + nonce + "." + body)
        .digest("hex");
    let response: Response;
    try {
      response = await fetch(new URL("/api/internal/directory-bridge", url), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-trixus-time": timestamp,
          "x-trixus-nonce": nonce,
          "x-trixus-signature": signature,
        },
        body,
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      throw new ServiceUnavailableException({ code: "DIRECTORY_BRIDGE_UNAVAILABLE" });
    }
    if (!response.ok) throw new ServiceUnavailableException({ code: "DIRECTORY_BRIDGE_REJECTED" });
    return response.json() as Promise<T>;
  }
  async enqueueMissing(input: Parameters<ContactEnrichmentPort["enqueueMissing"]>[0]) {
    try {
      if (input.contacts.length)
        await this.request("enrich.photos", {
          tenantId: input.tenantId,
          contactIds: input.contacts.map((c) => c.id),
        });
    } catch {
      this.logger.warn({ event: "directory.enrichment.unavailable" });
    }
  }
  async enqueuePlaceholderNames(
    input: Parameters<ContactEnrichmentPort["enqueuePlaceholderNames"]>[0],
  ) {
    try {
      if (input.contacts.length)
        await this.request("enrich.names", {
          tenantId: input.tenantId,
          contactIds: input.contacts.map((c) => c.id),
        });
    } catch {
      this.logger.warn({ event: "directory.enrichment.unavailable" });
    }
  }
  async syncMissing(input: Parameters<ContactEnrichmentPort["syncMissing"]>[0]) {
    if (!input.contacts.length) return new Map<string, string>();
    const result = await this.request<{ entries: [string, string][] }>("enrich.photos.sync", {
      tenantId: input.tenantId,
      contactIds: input.contacts.map((c) => c.id),
    });
    return new Map<string, string>(result.entries);
  }
  async findContacts(input: Parameters<DirectoryAgendaPort["findContacts"]>[0]) {
    return (
      await this.request<{ contacts: Awaited<ReturnType<DirectoryAgendaPort["findContacts"]>> }>(
        "agenda.read",
        input,
      )
    ).contacts;
  }
  async publishContactUpdated(input: Parameters<DirectoryEventsPort["publishContactUpdated"]>[0]) {
    await this.publishDurably("event.contact", input);
  }
  async publishContactTagsUpdated(
    input: Parameters<DirectoryEventsPort["publishContactTagsUpdated"]>[0],
  ) {
    await this.publishDurably("event.tags", input);
  }
  async publishAssignmentUpdated(
    input: Parameters<DirectoryEventsPort["publishAssignmentUpdated"]>[0],
  ) {
    await this.publishDurably("event.assignment", input);
  }
  async publishConversationUpdated(
    input: Parameters<DirectoryEventsPort["publishConversationUpdated"]>[0],
  ) {
    await this.publishDurably("event.conversation", input);
  }
  async deliverEvent(operation: string, payload: unknown) {
    await this.request(operation, payload);
  }
  transactionEvents(tx: Prisma.TransactionClient, eventIds: string[]): DirectoryEventsPort {
    const record = async (
      operation: string,
      input: { tenantId: string; contactId?: string; conversationId?: string },
    ) => {
      const event = await tx.outboxEvent.create({
        data: {
          tenantId: input.tenantId,
          type: "directory.event.publish.requested",
          aggregateId: randomUUID(),
          payload: JSON.parse(JSON.stringify({ operation, input })),
        },
      });
      eventIds.push(event.id);
    };
    return {
      publishContactUpdated: (input) => record("event.contact", input),
      publishContactTagsUpdated: (input) => record("event.tags", input),
      publishAssignmentUpdated: (input) => record("event.assignment", input),
      publishConversationUpdated: (input) => record("event.conversation", input),
    };
  }
  async flushEvents(eventIds: string[]) {
    for (const id of eventIds) {
      try {
        const processingAt = new Date();
        const claim = await this.prisma.outboxEvent.updateMany({
          where: { id, status: "PENDING", type: "directory.event.publish.requested" },
          data: { status: "PROCESSING", processingAt, attempts: { increment: 1 } },
        });
        if (claim.count !== 1) continue;
        const event = await this.prisma.outboxEvent.findUniqueOrThrow({
          where: { id, processingAt, status: "PROCESSING" },
        });
        const own = {
          id: event.id,
          tenantId: event.tenantId,
          type: "directory.event.publish.requested",
          status: "PROCESSING" as const,
          processingAt: event.processingAt,
          attempts: event.attempts,
        };
        const payload = event.payload as { operation: string; input: unknown };
        try {
          await this.deliverEvent(payload.operation, payload.input);
          await this.prisma.outboxEvent.updateMany({
            where: own,
            data: {
              status: "PROCESSED",
              processedAt: new Date(),
              processingAt: null,
              lastError: null,
            },
          });
        } catch {
          await this.prisma.outboxEvent.updateMany({
            where: own,
            data: {
              status: "FAILED",
              processingAt: null,
              lastError: "Directory event delivery unavailable",
            },
          });
        }
      } catch {
        this.logger.warn({ event: "directory.event.pending", outboxEventId: id });
      }
    }
  }
  private async publishDurably(
    operation: string,
    input: { tenantId: string; contactId?: string; conversationId?: string },
  ) {
    const event = await this.prisma.outboxEvent.create({
      data: {
        tenantId: input.tenantId,
        type: "directory.event.publish.requested",
        aggregateId: randomUUID(),
        payload: JSON.parse(JSON.stringify({ operation, input })),
      },
    });
    await this.flushEvents([event.id]);
  }
}
