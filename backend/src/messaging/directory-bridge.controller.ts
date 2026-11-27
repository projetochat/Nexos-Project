import { ConversationRoutingCoordinator } from "../conversations/conversation-routing-coordinator.service";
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
  Optional,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHmac, timingSafeEqual } from "node:crypto";
import { isUUID } from "class-validator";
import { PrismaService } from "../prisma/prisma.service";
import { ContactProfilePictureSyncService } from "./contact-profile-picture-sync.service";
import { EvolutionClient } from "./evolution/evolution.client";
import { RealtimePublisher } from "../realtime/realtime.publisher";
/** Process-authenticated Chat adapter. Directory never starts the photo timers or gateway. */
@Controller("internal/directory-bridge")
export class DirectoryBridgeController implements OnModuleDestroy {
  private stopping = false;
  private readonly pending = new Set<Promise<unknown>>();
  private readonly nonces = new Map<string, number>();
  constructor(
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ContactProfilePictureSyncService)
    private readonly pictures: ContactProfilePictureSyncService,
    @Inject(EvolutionClient) private readonly evolution: EvolutionClient,
    @Inject(RealtimePublisher) private readonly events: RealtimePublisher,
    @Optional()
    @Inject(ConversationRoutingCoordinator)
    private readonly routing?: ConversationRoutingCoordinator,
  ) {}
  @Post()
  async execute(
    @Body() input: { version?: number; operation?: string; payload?: Record<string, unknown> },
    @Headers("x-trixus-time") timestamp?: string,
    @Headers("x-trixus-nonce") nonce?: string,
    @Headers("x-trixus-signature") signature?: string,
  ) {
    if (this.stopping) throw new ServiceUnavailableException({ code: "DIRECTORY_BRIDGE_STOPPING" });
    const work = this.executeAccepted(input, timestamp, nonce, signature);
    this.pending.add(work);
    try {
      return await work;
    } finally {
      this.pending.delete(work);
    }
  }
  private async executeAccepted(
    input: { version?: number; operation?: string; payload?: Record<string, unknown> },
    timestamp?: string,
    nonce?: string,
    signature?: string,
  ) {
    const secret = this.config.get<string>("TRIXUS_DIRECTORY_BRIDGE_SECRET");
    if (
      !secret ||
      secret.length < 32 ||
      !timestamp ||
      !/^\d{13}$/.test(timestamp) ||
      Math.abs(Date.now() - Number(timestamp)) > 60000 ||
      !nonce ||
      !isUUID(nonce) ||
      !signature ||
      !/^\w{64}$/.test(signature)
    )
      throw new UnauthorizedException({ code: "DIRECTORY_BRIDGE_UNAUTHORIZED" });
    const expected = createHmac("sha256", secret)
      .update(timestamp + "." + nonce + "." + JSON.stringify(input))
      .digest("hex");
    if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected)))
      throw new UnauthorizedException({ code: "DIRECTORY_BRIDGE_UNAUTHORIZED" });
    for (const [n, t] of this.nonces) if (t < Date.now()) this.nonces.delete(n);
    if (this.nonces.has(nonce)) throw new ConflictException({ code: "DIRECTORY_BRIDGE_REPLAY" });
    if (this.nonces.size >= 10000) throw new ConflictException({ code: "DIRECTORY_BRIDGE_BUSY" });
    this.nonces.set(nonce, Number(timestamp) + 60000);
    const p = input?.payload;
    if (
      input?.version !== 1 ||
      typeof input.operation !== "string" ||
      !p ||
      typeof p.tenantId !== "string" ||
      !isUUID(p.tenantId)
    )
      throw new BadRequestException({ code: "DIRECTORY_BRIDGE_PAYLOAD_INVALID" });
    if (["enrich.photos", "enrich.names", "enrich.photos.sync"].includes(input.operation)) {
      if (
        !Array.isArray(p.contactIds) ||
        p.contactIds.length > 10000 ||
        p.contactIds.some((id: unknown) => typeof id !== "string" || !isUUID(id))
      )
        throw new BadRequestException({ code: "DIRECTORY_BRIDGE_PAYLOAD_INVALID" });
      const contacts = await this.prisma.contact.findMany({
        where: { tenantId: p.tenantId, id: { in: p.contactIds as string[] }, archivedAt: null },
        select: {
          id: true,
          tenantId: true,
          name: true,
          phone: true,
          normalizedPhone: true,
          avatarUrl: true,
          instance: true,
          instanceIds: true,
        },
      });
      const conversations =
        input.operation === "enrich.names"
          ? await this.prisma.conversation.findMany({
              where: {
                tenantId: p.tenantId,
                contactId: { in: contacts.map((contact) => contact.id) },
              },
              select: { contactId: true, externalChatId: true },
              orderBy: { createdAt: "desc" },
            })
          : [];
      const target = {
        tenantId: p.tenantId,
        contacts: contacts.map((contact) => ({
          ...contact,
          remoteJid:
            conversations.find((conversation) => conversation.contactId === contact.id)
              ?.externalChatId ?? undefined,
        })),
      };
      if (input.operation === "enrich.photos") this.pictures.enqueueMissing(target);
      else if (input.operation === "enrich.names") this.pictures.enqueuePlaceholderNames(target);
      else return { entries: [...(await this.pictures.syncMissing(target))] };
      return { accepted: true };
    }
    if (input.operation === "agenda.read") {
      if (
        typeof p.instanceName !== "string" ||
        !(await this.prisma.messagingConnection.findFirst({
          where: { tenantId: p.tenantId, externalReference: p.instanceName, archivedAt: null },
          select: { id: true },
        }))
      )
        throw new BadRequestException({ code: "DIRECTORY_BRIDGE_SCOPE_INVALID" });
      return { contacts: await this.evolution.findContacts({ instanceName: p.instanceName }) };
    }
    if (
      (p.contactId !== undefined && (typeof p.contactId !== "string" || !isUUID(p.contactId))) ||
      (p.conversationId !== undefined &&
        (typeof p.conversationId !== "string" || !isUUID(p.conversationId)))
    )
      throw new BadRequestException({ code: "DIRECTORY_BRIDGE_PAYLOAD_INVALID" });
    const methods = {
      "event.contact": "publishContactUpdated",
      "event.tags": "publishContactTagsUpdated",
      "event.assignment": "publishAssignmentUpdated",
      "event.conversation": "publishConversationUpdated",
    } as const;
    await this.events.assertTransportAvailable();
    const method = Object.hasOwn(methods, input.operation)
      ? methods[input.operation as keyof typeof methods]
      : undefined;
    if (!method) throw new BadRequestException({ code: "DIRECTORY_BRIDGE_OPERATION_INVALID" });
    if (
      p.contactId &&
      !(await this.prisma.contact.findFirst({
        where: { tenantId: p.tenantId, id: p.contactId as string },
        select: { id: true },
      }))
    )
      throw new BadRequestException({ code: "DIRECTORY_BRIDGE_SCOPE_INVALID" });
    if (
      p.conversationId &&
      !(await this.prisma.conversation.findFirst({
        where: { tenantId: p.tenantId, id: p.conversationId as string },
        select: { id: true },
      }))
    )
      throw new BadRequestException({ code: "DIRECTORY_BRIDGE_SCOPE_INVALID" });
    if (input.operation === "event.contact" && p.contactId && this.routing)
      await this.routing.contactChanged(p.tenantId, p.contactId as string);
    (this.events[method] as (input: unknown) => void).call(this.events, p);
    return { accepted: true };
  }
  async onModuleDestroy() {
    this.stopping = true;
    await Promise.allSettled([...this.pending]);
    this.nonces.clear();
  }
}
