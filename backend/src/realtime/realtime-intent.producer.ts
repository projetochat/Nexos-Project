import { assertSubscriberReady } from "../processing/subscriber-checkpoint";
import { correlationMetadata } from "../common/technical-telemetry";
import { EventDeliveryLedger } from "../processing/event-delivery-ledger";
import { Inject, Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";
import { realtimeConfig } from "./realtime.config";
import {
  REALTIME_DOMAIN_EVENTS,
  REALTIME_PUBLISH_REQUESTED,
  type RealtimeIntent,
} from "./realtime-intent";
import type { RealtimeServerEvent } from "./realtime-events";
/** Prepared producer only; no Gateway or polling. Notifications reconcile from authoritative data on reconnect. */
@Injectable()
export class RealtimeIntentProducer implements OnModuleDestroy {
  private readonly pending = new Set<Promise<void>>();
  private readonly logger = new Logger(RealtimeIntentProducer.name);
  private stopping = false;
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConfigService) private readonly settings: ConfigService,
  ) {}
  get config() {
    return realtimeConfig(this.settings);
  }
  isPublishingAvailable() {
    return (
      !this.stopping &&
      this.config.enabled &&
      !!this.settings.get<string>("TRIXUS_REALTIME_BRIDGE_URL") &&
      (this.settings.get<string>("TRIXUS_REALTIME_BRIDGE_SECRET")?.length ?? 0) >= 32
    );
  }
  async sharedAdapterReadiness() {
    try {
      const base = this.settings.get<string>("TRIXUS_REALTIME_BRIDGE_URL");
      if (!base) return false;
      return (
        await fetch(new URL("/api/health/ready", base), { signal: AbortSignal.timeout(1000) })
      ).ok;
    } catch {
      return false;
    }
  }
  async health() {
    const { enabled, redisAdapterEnabled } = this.config;
    const ready = enabled && (await this.sharedAdapterReadiness());
    return {
      enabled,
      status: !enabled ? "down" : ready ? "up" : "degraded",
      adapter: redisAdapterEnabled ? (ready ? "redis" : "redis_degraded") : "memory",
    };
  }
  publish(target: Record<string, string>, event: RealtimeServerEvent, data: unknown) {
    if (!this.config.enabled || this.stopping) return;
    const task = this.record(target, event, data)
      .then(() => undefined)
      .catch(() => {
        this.logger.error({
          event: "realtime.intent.persist.failed",
          wireEvent: event,
          reconciliation: "authoritative-state-refetch",
        });
      })
      .finally(() => this.pending.delete(task));
    this.pending.add(task);
  }
  async record(target: Record<string, string>, event: RealtimeServerEvent, data: unknown) {
    if (!REALTIME_DOMAIN_EVENTS.has(event)) throw Error("Unsupported realtime domain event");
    const keys = Object.keys(target);
    if (keys.length !== 1) throw Error("Invalid realtime target");
    const key = keys[0],
      id = target[key];
    let tenantId: string | undefined;
    if (key === "tenantId") tenantId = id;
    else if (key === "conversationId")
      tenantId = (
        await this.prisma.conversation.findUnique({ where: { id }, select: { tenantId: true } })
      )?.tenantId;
    else if (key === "membershipId")
      tenantId = (
        await this.prisma.tenantMembership.findUnique({ where: { id }, select: { tenantId: true } })
      )?.tenantId;
    else if (key === "departmentId")
      tenantId = (
        await this.prisma.department.findUnique({ where: { id }, select: { tenantId: true } })
      )?.tenantId;
    else if (key === "ticketId")
      tenantId = (
        await this.prisma.ticket.findUnique({ where: { id }, select: { tenantId: true } })
      )?.tenantId;
    else if (key === "campaignId")
      tenantId = (
        await this.prisma.campaign.findUnique({ where: { id }, select: { tenantId: true } })
      )?.tenantId;
    if (!tenantId) throw Error("Realtime target not found");
    const payload = data as { tenantId?: string; membershipId?: string } | null;
    if (
      !payload ||
      typeof payload !== "object" ||
      (payload.tenantId && payload.tenantId !== tenantId) ||
      (key === "membershipId" && payload.membershipId && payload.membershipId !== id)
    )
      throw Error("Realtime payload scope mismatch");
    const intent: RealtimeIntent = {
      version: 1,
      tenantId,
      target,
      event,
      data,
      ...correlationMetadata(),
    };
    const creationData = {
      tenantId,
      type: REALTIME_PUBLISH_REQUESTED,
      aggregateId: `realtime:${randomUUID()}`,
      payload: JSON.parse(JSON.stringify(intent)),
    };
    if (this.settings.get<string>("TRIXUS_EVENT_LEDGER_ENABLED") !== "true")
      return this.prisma.outboxEvent.create({ data: creationData, select: { id: true } });
    return this.prisma.$transaction(async (tx) => {
      await assertSubscriberReady(tx);
      const event = await tx.outboxEvent.create({ data: creationData, select: { id: true } });
      await new EventDeliveryLedger(this.prisma).enqueue(tx, {
        tenantId,
        eventId: event.id,
        subscriber: "realtime.transport.v1",
        aggregateKey: key + ":" + id,
        version: 1,
        payload: creationData.payload,
      });
      return event;
    });
  }
  async onModuleDestroy() {
    this.stopping = true;
    await Promise.all([...this.pending]);
  }
}
