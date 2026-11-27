import { isDeepStrictEqual } from "node:util";
import {
  Body,
  Controller,
  Headers,
  Inject,
  Post,
  UnauthorizedException,
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
  OnModuleDestroy,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHmac, timingSafeEqual, createHash } from "node:crypto";
import { isUUID } from "class-validator";
import Redis from "ioredis";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeService } from "../realtime/realtime.service";
import {
  TICKET_EVENT_METHODS,
  TICKET_EVENT_REQUESTED,
  ticketEventTargets,
  type TicketEventIntent,
} from "../tickets/ticket-event-contract";
/** The realtime transport owns audience validation and emission; the writer authenticates each persisted intent. */
@Controller("internal/ticket-events")
export class TicketEventBridgeController implements OnModuleDestroy {
  private stopping = false;
  private readonly pending = new Set<Promise<unknown>>();
  private redis?: Redis;
  private connecting?: Promise<unknown>;
  constructor(
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(RealtimeService) private readonly realtime: RealtimeService,
  ) {}
  @Post()
  async execute(
    @Body() input: { version?: number; eventId?: string; intent?: TicketEventIntent },
    @Headers("x-trixus-time") timestamp?: string,
    @Headers("x-trixus-nonce") nonce?: string,
    @Headers("x-trixus-signature") signature?: string,
  ) {
    if (this.stopping)
      throw new ServiceUnavailableException({ code: "TICKET_EVENT_BRIDGE_STOPPING" });
    const work = this.executeAccepted(input, timestamp, nonce, signature);
    this.pending.add(work);
    try {
      return await work;
    } finally {
      this.pending.delete(work);
    }
  }
  private async executeAccepted(
    input: { version?: number; eventId?: string; intent?: TicketEventIntent },
    timestamp?: string,
    nonce?: string,
    signature?: string,
  ) {
    const secret = this.config.get<string>("TRIXUS_TICKET_EVENT_BRIDGE_SECRET");
    if (
      !secret ||
      secret.length < 32 ||
      !timestamp ||
      !/^\d{13}$/.test(timestamp) ||
      Math.abs(Date.now() - Number(timestamp)) > 60000 ||
      !nonce ||
      !isUUID(nonce) ||
      !signature ||
      !/^[a-f0-9]{64}$/.test(signature)
    )
      throw new UnauthorizedException({ code: "TICKET_EVENT_BRIDGE_UNAUTHORIZED" });
    const expected = createHmac("sha256", secret)
      .update(timestamp + "." + nonce + "." + JSON.stringify(input))
      .digest("hex");
    if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected)))
      throw new UnauthorizedException({ code: "TICKET_EVENT_BRIDGE_UNAUTHORIZED" });
    if (
      input.version !== 1 ||
      !input.eventId ||
      !isUUID(input.eventId) ||
      input.intent?.version !== 1 ||
      !Object.hasOwn(TICKET_EVENT_METHODS, input.intent.method) ||
      !isUUID(input.intent.input?.tenantId) ||
      !isUUID(input.intent.input?.ticketId)
    )
      throw new BadRequestException({ code: "TICKET_EVENT_BRIDGE_PAYLOAD_INVALID" });
    const row = await this.prisma.outboxEvent.findFirst({
      where: {
        id: input.eventId,
        tenantId: input.intent.input.tenantId,
        type: TICKET_EVENT_REQUESTED,
      },
      select: { payload: true, createdAt: true },
    });
    if (!row || !isDeepStrictEqual(row.payload, input.intent))
      throw new BadRequestException({ code: "TICKET_EVENT_BRIDGE_SCOPE_INVALID" });
    try {
      if (!this.redis) {
        const url = this.config.get<string>("REDIS_URL");
        if (!url) throw Error("Redis required");
        this.redis = new Redis(url, {
          lazyConnect: true,
          maxRetriesPerRequest: 1,
          enableOfflineQueue: false,
          connectTimeout: 1000,
          commandTimeout: 1000,
          retryStrategy: () => null,
        });
        this.redis.on("error", () => {});
        this.connecting = this.redis.connect();
      }
      await this.connecting;
      const accepted = await this.redis.set(
        `trixus:ticket-bridge:nonce:${nonce}`,
        "1",
        "PX",
        Math.max(1, Number(timestamp) + 60000 - Date.now()),
        "NX",
      );
      if (!accepted) throw new ConflictException({ code: "TICKET_EVENT_BRIDGE_REPLAY" });
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      this.redis?.disconnect();
      this.redis = undefined;
      this.connecting = undefined;
      throw new ServiceUnavailableException({ code: "TICKET_EVENT_BRIDGE_NONCE_UNAVAILABLE" });
    }
    for (const delivery of ticketEventTargets(input.intent)) {
      const hex = createHash("sha256")
        .update(input.eventId + ":" + delivery.scope)
        .digest("hex");
      const stableId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
      await this.realtime.publishAwaitable(
        delivery.target,
        TICKET_EVENT_METHODS[input.intent.method],
        delivery.data,
        { eventId: stableId, occurredAt: row.createdAt },
      );
    }
    return { accepted: true };
  }
  async onModuleDestroy() {
    this.stopping = true;
    await Promise.allSettled([...this.pending]);
    this.redis?.disconnect();
    this.redis = undefined;
    this.connecting = undefined;
  }
}
