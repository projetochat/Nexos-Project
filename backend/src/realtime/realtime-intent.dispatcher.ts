import { assertSubscriberReady } from "../processing/subscriber-checkpoint";
import { correlationMetadata } from "../common/technical-telemetry";
import {
  EventDeliveryLedger,
  eventChecksum,
  type DeliveryClaim,
} from "../processing/event-delivery-ledger";
import { Inject, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHmac, randomUUID } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";
import {
  REALTIME_PUBLISH_REQUESTED,
  REALTIME_DOMAIN_EVENTS,
  type RealtimeIntent,
} from "./realtime-intent";
/** Prepared writer/processor port. No gateway, timer or consumer is started here. */
@Injectable()
export class RealtimeIntentDispatcher {
  private readonly logger = new Logger(RealtimeIntentDispatcher.name);
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}
  enabled() {
    return this.config.get<string>("TRIXUS_REALTIME_INTENT_PROCESSOR_ENABLED") === "true";
  }
  configured() {
    const base = this.config.get<string>("TRIXUS_REALTIME_BRIDGE_URL"),
      secret = this.config.get<string>("TRIXUS_REALTIME_BRIDGE_SECRET");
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
  private admitted(gate: () => boolean) {
    try {
      return gate() === true;
    } catch {
      return false;
    }
  }
  async deliver(eventId: string, signal?: AbortSignal, admission: () => boolean = () => true) {
    if (!this.admitted(admission)) return false;
    const processingAt = new Date();
    const claimed = await this.prisma.outboxEvent.updateMany({
      where: {
        id: eventId,
        type: REALTIME_PUBLISH_REQUESTED,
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
      type: REALTIME_PUBLISH_REQUESTED,
      status: "PROCESSING" as const,
      processingAt,
    };
    const ledger =
      this.config.get<string>("TRIXUS_EVENT_LEDGER_ENABLED") === "true"
        ? new EventDeliveryLedger(this.prisma)
        : null;
    let receipt: DeliveryClaim | null = null;
    try {
      if (!this.configured())
        throw new ServiceUnavailableException({ code: "REALTIME_EVENT_BRIDGE_NOT_CONFIGURED" });
      const event = await this.prisma.outboxEvent.findUniqueOrThrow({ where: { id: eventId } });
      if (event.status !== "PROCESSING" || event.processingAt?.getTime() !== processingAt.getTime())
        return false;
      const intent = event.payload as unknown as RealtimeIntent;
      if (ledger) {
        await this.prisma.$transaction((tx) =>
          ledger.enqueue(tx, {
            tenantId: event.tenantId,
            eventId: event.id,
            subscriber: "realtime.transport.v1",
            aggregateKey: Object.entries(intent.target ?? {})
              .flat()
              .join(":"),
            version: intent.version,
            payload: event.payload,
          }),
        );
        receipt = await ledger.claim(event.tenantId, "realtime.transport.v1", event.id, true);
        if (!receipt) {
          const state = await ledger.status(event.tenantId, "realtime.transport.v1", event.id);
          const terminal = state && ["REJECTED", "UNKNOWN"].includes(state.status);
          await this.prisma.outboxEvent.updateMany({
            where: own,
            data: terminal
              ? {
                  status: "FAILED",
                  processingAt: null,
                  attempts: 25,
                  lastError: state.lastErrorCode ?? "SUBSCRIBER_RECONCILIATION_REQUIRED",
                }
              : { status: "PENDING", processingAt: null, attempts: { decrement: 1 } },
          });
          return false;
        }
        if (receipt.checksum !== eventChecksum(event.payload))
          throw Error("REALTIME_RECEIPT_PAYLOAD_MISMATCH");
      }

      if (
        intent?.version !== 1 ||
        !REALTIME_DOMAIN_EVENTS.has(intent.event) ||
        intent.tenantId !== event.tenantId
      )
        throw Error("Invalid ticket event intent");
      const body = JSON.stringify({ version: 1, eventId, intent }),
        timestamp = String(Date.now()),
        nonce = randomUUID();
      const signature = createHmac(
        "sha256",
        this.config.get<string>("TRIXUS_REALTIME_BRIDGE_SECRET")!,
      )
        .update(timestamp + "." + nonce + "." + body)
        .digest("hex");
      const response = await fetch(
        new URL(
          "/api/internal/realtime-events",
          this.config.get<string>("TRIXUS_REALTIME_BRIDGE_URL")!,
        ),
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-trixus-time": timestamp,
            "x-trixus-nonce": nonce,
            "x-trixus-signature": signature,
            ...(correlationMetadata(intent.correlationId).correlationId
              ? { "x-request-id": intent.correlationId! }
              : {}),
          },
          body,
          signal: signal
            ? AbortSignal.any([signal, AbortSignal.timeout(10000)])
            : AbortSignal.timeout(10000),
        },
      );
      if (!response.ok || ((await response.json()) as { accepted?: boolean }).accepted !== true)
        throw Error("Ticket event bridge rejected publication");
      const mark = async (tx: Pick<PrismaService, "outboxEvent">) => {
        const completed = await tx.outboxEvent.updateMany({
          where: own,
          data: {
            status: "PROCESSED",
            processedAt: new Date(),
            processingAt: null,
            lastError: null,
          },
        });
        if (completed.count !== 1) throw Error("REALTIME_SOURCE_CLAIM_LOST");
      };
      if (ledger && receipt)
        await ledger.acknowledge(receipt, (tx) => mark(tx as unknown as PrismaService));
      else await mark(this.prisma);
      return true;
    } catch {
      if (ledger && receipt)
        await ledger.fail(receipt, "REALTIME_EVENT_DELIVERY_UNRESOLVED", "unknown", true);
      await this.prisma.outboxEvent.updateMany({
        where: own,
        data: {
          status: "FAILED",
          processingAt: null,
          lastError: "REALTIME_EVENT_DELIVERY_UNRESOLVED",
        },
      });
      return false;
    }
  }
  async processPending(limit = 25, signal?: AbortSignal, admission: () => boolean = () => true) {
    if (!this.admitted(admission)) return { scanned: 0, processed: 0 };
    if (!this.enabled()) return { scanned: 0, processed: 0 };
    if (this.config.get<string>("TRIXUS_EVENT_LEDGER_ENABLED") === "true")
      await assertSubscriberReady(this.prisma);
    await this.prisma.outboxEvent.updateMany({
      where: {
        type: REALTIME_PUBLISH_REQUESTED,
        status: "PROCESSING",
        processingAt: { lt: new Date(Date.now() - 300000) },
      },
      data: {
        status: "FAILED",
        processingAt: null,
        lastError: "INTERRUPTED_REALTIME_EVENT_DELIVERY",
      },
    });
    const events = await this.prisma.outboxEvent.findMany({
      where: {
        type: REALTIME_PUBLISH_REQUESTED,
        OR: [
          { status: "PENDING" },
          { status: "FAILED", updatedAt: { lte: new Date(Date.now() - 60000) } },
        ],
        attempts: { lt: 25 },
      },
      orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
      take: limit,
      select: { id: true },
    });
    let processed = 0;
    for (const event of events) {
      if (signal?.aborted || !this.admitted(admission)) break;
      if (await this.deliver(event.id, signal, admission)) processed++;
    }
    return { scanned: events.length, processed };
  }
}
