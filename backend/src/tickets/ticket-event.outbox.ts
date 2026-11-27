import { Inject, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHmac, randomUUID } from "node:crypto";
import type { Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import {
  TICKET_EVENT_REQUESTED,
  TICKET_EVENT_METHODS,
  type TicketEventMethod,
  type TicketEventInput,
  type TicketEventIntent,
} from "./ticket-event-contract";
/** Prepared writer/processor port. No gateway, timer or consumer is started here. */
@Injectable()
export class TicketEventOutbox {
  private readonly logger = new Logger(TicketEventOutbox.name);
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}
  enabled() {
    return this.config.get<string>("TRIXUS_TICKET_EVENT_OUTBOX_ENABLED") === "true";
  }
  configured() {
    const base = this.config.get<string>("TRIXUS_TICKET_EVENT_BRIDGE_URL"),
      secret = this.config.get<string>("TRIXUS_TICKET_EVENT_BRIDGE_SECRET");
    if (!base || !secret || secret.length < 32) return false;
    try {
      const url = new URL(base);
      return (
        ["http:", "https:"].includes(url.protocol) &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash
      );
    } catch {
      return false;
    }
  }
  async record(tx: Prisma.TransactionClient, method: TicketEventMethod, input: TicketEventInput) {
    if (!this.enabled()) return;
    if (!Object.hasOwn(TICKET_EVENT_METHODS, method)) throw Error("Invalid ticket event method");
    await tx.outboxEvent.create({
      data: {
        tenantId: input.tenantId,
        type: TICKET_EVENT_REQUESTED,
        aggregateId: `tickets:event:${randomUUID()}`,
        payload: JSON.parse(JSON.stringify({ version: 1, method, input })),
      },
    });
  }
  async deliver(eventId: string, signal?: AbortSignal) {
    const processingAt = new Date();
    const claimed = await this.prisma.outboxEvent.updateMany({
      where: {
        id: eventId,
        type: TICKET_EVENT_REQUESTED,
        attempts: { lt: 25 },
        OR: [
          { status: "PENDING" },
          { status: "FAILED", updatedAt: { lte: new Date(Date.now() - 60000) } },
        ],
      },
      data: { status: "PROCESSING", processingAt, attempts: { increment: 1 } },
    });
    if (claimed.count !== 1) return false;
    const own = {
      id: eventId,
      type: TICKET_EVENT_REQUESTED,
      status: "PROCESSING" as const,
      processingAt,
    };
    try {
      if (!this.configured())
        throw new ServiceUnavailableException({ code: "TICKET_EVENT_BRIDGE_NOT_CONFIGURED" });
      const event = await this.prisma.outboxEvent.findUniqueOrThrow({ where: { id: eventId } });
      if (event.status !== "PROCESSING" || event.processingAt?.getTime() !== processingAt.getTime())
        return false;
      const intent = event.payload as unknown as TicketEventIntent;
      if (
        intent?.version !== 1 ||
        !Object.hasOwn(TICKET_EVENT_METHODS, intent.method) ||
        intent.input?.tenantId !== event.tenantId
      )
        throw Error("Invalid ticket event intent");
      const body = JSON.stringify({ version: 1, eventId, intent }),
        timestamp = String(Date.now()),
        nonce = randomUUID();
      const signature = createHmac(
        "sha256",
        this.config.get<string>("TRIXUS_TICKET_EVENT_BRIDGE_SECRET")!,
      )
        .update(timestamp + "." + nonce + "." + body)
        .digest("hex");
      const response = await fetch(
        new URL(
          "/api/internal/ticket-events",
          this.config.get<string>("TRIXUS_TICKET_EVENT_BRIDGE_URL")!,
        ),
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-trixus-time": timestamp,
            "x-trixus-nonce": nonce,
            "x-trixus-signature": signature,
          },
          body,
          signal: signal
            ? AbortSignal.any([signal, AbortSignal.timeout(10000)])
            : AbortSignal.timeout(10000),
        },
      );
      if (!response.ok || ((await response.json()) as { accepted?: boolean }).accepted !== true)
        throw Error("Ticket event bridge rejected publication");
      const completed = await this.prisma.outboxEvent.updateMany({
        where: own,
        data: { status: "PROCESSED", processedAt: new Date(), processingAt: null, lastError: null },
      });
      return completed.count === 1;
    } catch {
      await this.prisma.outboxEvent.updateMany({
        where: own,
        data: {
          status: "FAILED",
          processingAt: null,
          lastError: "TICKET_EVENT_DELIVERY_UNRESOLVED",
        },
      });
      return false;
    }
  }
  async flushTicket(tenantId: string, ticketId: string) {
    try {
      await this.processPending(25, undefined, tenantId, ticketId);
    } catch {
      this.logger.warn({ event: "ticket.event.pending", tenantId, ticketId });
    }
  }
  async processPending(limit = 25, signal?: AbortSignal, tenantId?: string, ticketId?: string) {
    if (!this.enabled()) return { scanned: 0, processed: 0 };
    await this.prisma.outboxEvent.updateMany({
      where: {
        type: TICKET_EVENT_REQUESTED,
        tenantId,
        status: "PROCESSING",
        processingAt: { lt: new Date(Date.now() - 300000) },
      },
      data: {
        status: "FAILED",
        processingAt: null,
        lastError: "INTERRUPTED_TICKET_EVENT_DELIVERY",
      },
    });
    const events = await this.prisma.outboxEvent.findMany({
      where: {
        type: TICKET_EVENT_REQUESTED,
        tenantId,
        OR: [
          { status: "PENDING" },
          { status: "FAILED", updatedAt: { lte: new Date(Date.now() - 60000) } },
        ],
        attempts: { lt: 25 },
        ...(ticketId ? { payload: { path: ["input", "ticketId"], equals: ticketId } } : {}),
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: limit,
      select: { id: true },
    });
    let processed = 0;
    for (const event of events) {
      if (signal?.aborted) break;
      if (await this.deliver(event.id, signal)) processed++;
    }
    return { scanned: events.length, processed };
  }
}
