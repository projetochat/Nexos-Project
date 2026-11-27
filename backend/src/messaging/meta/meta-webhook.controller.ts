import {
  BadRequestException,
  Controller,
  Get,
  Post,
  Param,
  Query,
  Req,
  Res,
  Headers,
  HttpCode,
  Inject,
  UnauthorizedException,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { createHash, timingSafeEqual } from "node:crypto";
import { MetaAppStore, type MetaAppSecret } from "./meta-app-store.service";
import { MetaRuntime } from "./meta-runtime.service";
import { verifyMetaSignature } from "./meta-cloud.protocol";
import { translateMetaWebhook } from "./meta-cloud.webhook";
import { MessagingInboundService } from "../messaging-inbound.service";
import { MessagingReactionService } from "../messaging-reaction.service";
import { MessagingStatusService } from "../messaging-status.service";
import { maxSizeBytes } from "../media/messaging-media-storage.service";
import { withMessagingServiceEnabled } from "../service-availability";
@Controller("webhooks/meta")
export class MetaWebhookController {
  constructor(
    @Inject(MetaAppStore) private readonly store: MetaAppStore,
    @Inject(MetaRuntime) private readonly runtime: MetaRuntime,
    @Inject(MessagingInboundService) private readonly inbound: MessagingInboundService,
    @Inject(MessagingReactionService) private readonly reactions: MessagingReactionService,
    @Inject(MessagingStatusService) private readonly statuses: MessagingStatusService,
  ) {}
  @Get(":appKey") async verify(
    @Param("appKey") key: string,
    @Query() query: Record<string, string>,
    @Res() res: Response,
  ) {
    const app = await this.store.appForWebhook(key),
      secret = this.store.crypto.open<MetaAppSecret>(app.secret_box, app.tenant_id, key);
    const token = query["hub.verify_token"];
    if (
      query["hub.mode"] !== "subscribe" ||
      typeof token !== "string" ||
      token.length > 1024 ||
      !timingSafeEqual(
        createHash("sha256").update(token).digest(),
        createHash("sha256").update(secret.verifyToken).digest(),
      ) ||
      !/^\d{1,100}$/.test(query["hub.challenge"] ?? "")
    )
      throw new UnauthorizedException("Verificação Meta inválida.");
    res.setHeader("Cache-Control", "no-store");
    res.type("text/plain").send(query["hub.challenge"]);
  }
  @Post(":appKey") @HttpCode(200) async receive(
    @Param("appKey") key: string,
    @Req() req: Request & { rawBody?: Buffer },
    @Headers("x-hub-signature-256") signature?: string,
  ) {
    const app = await this.store.appForWebhook(key),
      secret = this.store.crypto.open<MetaAppSecret>(app.secret_box, app.tenant_id, key);
    if (!req.rawBody || req.rawBody.length > 1048576)
      throw new BadRequestException("Corpo assinado Meta indisponível.");
    verifyMetaSignature(req.rawBody, signature, secret.appSecret);
    const root = req.body;
    if (
      !root ||
      root.object !== "whatsapp_business_account" ||
      !Array.isArray(root.entry) ||
      root.entry.length > 100
    )
      throw new BadRequestException("Webhook Meta inválido.");
    const bindings = await this.store.webhookBindings(app);
    let accepted = 0;
    for (const entry of root.entry) {
      if (!entry || !Array.isArray(entry.changes) || entry.changes.length > 100)
        throw new BadRequestException("Webhook Meta inválido.");
      for (const change of entry.changes) {
        if (change?.field !== "messages") continue;
        const binding = bindings.find(
          (b) =>
            b.waba_id === String(entry.id) &&
            b.phone_id === String(change.value?.metadata?.phone_number_id),
        );
        if (!binding) continue;
        const events = translateMetaWebhook(
          { object: root.object, entry: [{ id: entry.id, changes: [change] }] },
          {
            tenantId: binding.tenant_id,
            connectionId: binding.connection_id,
            wabaId: binding.waba_id,
            phoneNumberId: binding.phone_id,
          },
        );
        await this.runtime.admit(binding.tenant_id, binding.connection_id);
        await withMessagingServiceEnabled(
          this.runtime.db,
          binding.tenant_id,
          binding.connection_id,
          async () => {
            for (const event of events.messages) {
              const existing = await this.runtime.db.message.findFirst({
                where: {
                  tenantId: binding.tenant_id,
                  connectionId: binding.connection_id,
                  externalMessageId: event.externalMessageId,
                },
                select: { id: true },
              });
              if (existing) {
                accepted++;
                continue;
              }
              if (event.metadata?.mediaRef) {
                const { client } = await this.runtime.load(
                  binding.tenant_id,
                  binding.connection_id,
                );
                const media = await client.downloadMedia(
                  event.metadata.mediaRef,
                  maxSizeBytes(event.type),
                );
                event.media = {
                  ...event.media,
                  inlineBody: media.body,
                  mimetype: media.mimeType ?? event.media?.mimetype,
                  sizeBytes: media.body.length,
                };
              }
              await this.inbound.process(event, { requireMediaReady: true });
              accepted++;
            }
            for (const status of events.statuses) await this.statuses.process(status);
            for (const reaction of events.reactions) await this.reactions.process(reaction);
          },
        );
      }
    }
    return { ok: true, accepted };
  }
}
