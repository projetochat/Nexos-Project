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
import { createHmac, timingSafeEqual } from "node:crypto";
import { isUUID } from "class-validator";
import Redis from "ioredis";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeService } from "./realtime.service";
import {
  REALTIME_DOMAIN_EVENTS,
  REALTIME_PUBLISH_REQUESTED,
  type RealtimeIntent,
} from "./realtime-intent";
/** The realtime transport owns audience validation and emission; the writer authenticates each persisted intent. */
@Controller("internal/realtime-events")
export class RealtimeEventBridgeController implements OnModuleDestroy {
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
    @Body() input: { version?: number; eventId?: string; intent?: RealtimeIntent },
    @Headers("x-trixus-time") timestamp?: string,
    @Headers("x-trixus-nonce") nonce?: string,
    @Headers("x-trixus-signature") signature?: string,
  ) {
    if (this.stopping)
      throw new ServiceUnavailableException({ code: "REALTIME_EVENT_BRIDGE_STOPPING" });
    const work = this.executeAccepted(input, timestamp, nonce, signature);
    this.pending.add(work);
    try {
      return await work;
    } finally {
      this.pending.delete(work);
    }
  }
  private async executeAccepted(
    input: { version?: number; eventId?: string; intent?: RealtimeIntent },
    timestamp?: string,
    nonce?: string,
    signature?: string,
  ) {
    const secret = this.config.get<string>("TRIXUS_REALTIME_BRIDGE_SECRET");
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
      throw new UnauthorizedException({ code: "REALTIME_EVENT_BRIDGE_UNAUTHORIZED" });
    const expected = createHmac("sha256", secret)
      .update(timestamp + "." + nonce + "." + JSON.stringify(input))
      .digest("hex");
    if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected)))
      throw new UnauthorizedException({ code: "REALTIME_EVENT_BRIDGE_UNAUTHORIZED" });
    if (
      input.version !== 1 ||
      !input.eventId ||
      !isUUID(input.eventId) ||
      input.intent?.version !== 1 ||
      !REALTIME_DOMAIN_EVENTS.has(input.intent.event) ||
      !isUUID(input.intent.tenantId) ||
      !input.intent.target ||
      Object.keys(input.intent.target).length !== 1 ||
      !Object.entries(input.intent.target).every(
        ([key, id]) =>
          [
            "tenantId",
            "conversationId",
            "membershipId",
            "departmentId",
            "ticketId",
            "campaignId",
          ].includes(key) && isUUID(id),
      )
    )
      throw new BadRequestException({ code: "REALTIME_EVENT_BRIDGE_PAYLOAD_INVALID" });
    const row = await this.prisma.outboxEvent.findFirst({
      where: {
        id: input.eventId,
        tenantId: input.intent.tenantId,
        type: REALTIME_PUBLISH_REQUESTED,
      },
      select: { payload: true, createdAt: true },
    });
    if (!row || !isDeepStrictEqual(row.payload, input.intent))
      throw new BadRequestException({ code: "REALTIME_EVENT_BRIDGE_SCOPE_INVALID" });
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
        `trixus:realtime-bridge:nonce:${nonce}`,
        "1",
        "PX",
        Math.max(1, Number(timestamp) + 60000 - Date.now()),
        "NX",
      );
      if (!accepted) throw new ConflictException({ code: "REALTIME_EVENT_BRIDGE_REPLAY" });
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      this.redis?.disconnect();
      this.redis = undefined;
      this.connecting = undefined;
      throw new ServiceUnavailableException({ code: "REALTIME_EVENT_BRIDGE_NONCE_UNAVAILABLE" });
    }
    const target = input.intent.target;
    const key = Object.keys(target)[0];
    let tenantId: string | undefined;
    if (key === "tenantId") tenantId = target[key];
    else if (key === "conversationId")
      tenantId = (
        await this.prisma.conversation.findUnique({
          where: { id: target[key] },
          select: { tenantId: true },
        })
      )?.tenantId;
    else if (key === "membershipId")
      tenantId = (
        await this.prisma.tenantMembership.findUnique({
          where: { id: target[key] },
          select: { tenantId: true },
        })
      )?.tenantId;
    else if (key === "departmentId")
      tenantId = (
        await this.prisma.department.findUnique({
          where: { id: target[key] },
          select: { tenantId: true },
        })
      )?.tenantId;
    else if (key === "ticketId")
      tenantId = (
        await this.prisma.ticket.findUnique({
          where: { id: target[key] },
          select: { tenantId: true },
        })
      )?.tenantId;
    else if (key === "campaignId")
      tenantId = (
        await this.prisma.campaign.findUnique({
          where: { id: target[key] },
          select: { tenantId: true },
        })
      )?.tenantId;
    const payload = input.intent.data as { tenantId?: string; membershipId?: string } | null;
    if (
      !payload ||
      typeof payload !== "object" ||
      (payload.tenantId && payload.tenantId !== tenantId) ||
      (key === "membershipId" && payload.membershipId && payload.membershipId !== target[key])
    )
      throw new BadRequestException({ code: "REALTIME_EVENT_BRIDGE_DATA_SCOPE_INVALID" });
    if (tenantId !== input.intent.tenantId)
      throw new BadRequestException({ code: "REALTIME_EVENT_BRIDGE_SCOPE_INVALID" });
    await this.realtime.publishAwaitable(
      target as Parameters<RealtimeService["publishAwaitable"]>[0],
      input.intent.event,
      input.intent.data,
      { eventId: input.eventId, occurredAt: row.createdAt },
    );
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
