import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Query,
  Res,
  Inject,
  UseGuards,
  Header,
} from "@nestjs/common";
import type { Response } from "express";
import type { AuthenticatedUser } from "../../auth/auth.types";
import { CurrentUser } from "../../auth/current-user.decorator";
import { JwtAuthGuard } from "../../auth/jwt-auth.guard";
import { PermissionsGuard } from "../../auth/permissions.guard";
import { RequirePermissions } from "../../auth/permissions.decorator";
import { MetaAppStore } from "./meta-app-store.service";
import { MetaConnectionService } from "./meta-connection.service";
import { approvedTemplates, prepareMetaTemplate } from "./meta-template";
import { MetaRuntime } from "./meta-runtime.service";
import { MessagingOutboundService } from "../messaging-outbound.service";
import { conversationVisibilityWhere } from "../../conversations/conversation-visibility";
@Controller("messaging/meta")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class MetaConfigurationController {
  constructor(
    @Inject(MetaAppStore) private readonly store: MetaAppStore,
    @Inject(MetaConnectionService) private readonly connections: MetaConnectionService,
    @Inject(MetaRuntime) private readonly runtime: MetaRuntime,
    @Inject(MessagingOutboundService) private readonly outbound: MessagingOutboundService,
  ) {}
  @Get("apps") @RequirePermissions("connections.read") @Header("Cache-Control", "no-store") list(
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.store.list(c);
  }
  @Post("apps") @RequirePermissions("connections.update") save(
    @CurrentUser() c: AuthenticatedUser,
    @Body() body: Parameters<MetaAppStore["saveApp"]>[1],
  ) {
    return this.store.saveApp(c, body);
  }
  @Get("apps/:id/verification-token")
  @RequirePermissions("connections.update")
  @Header("Cache-Control", "no-store")
  verifyToken(@CurrentUser() c: AuthenticatedUser, @Param("id") id: string) {
    return this.store.revealVerifyToken(c, id);
  }
  @Post("connections") @RequirePermissions("connections.create") create(
    @CurrentUser() c: AuthenticatedUser,
    @Body() body: Parameters<MetaAppStore["createConnection"]>[1],
  ) {
    return this.store.createConnection(c, body);
  }
  @Get("connections/:id")
  @RequirePermissions("connections.read")
  @Header("Cache-Control", "no-store")
  detail(@CurrentUser() c: AuthenticatedUser, @Param("id") id: string) {
    return this.connections.detail(c, id);
  }
  @Patch("connections/:id/token") @RequirePermissions("connections.update") token(
    @CurrentUser() c: AuthenticatedUser,
    @Param("id") id: string,
    @Body() body: { accessToken: string; revision: number },
  ) {
    return this.connections.saveToken(c, id, body.accessToken, body.revision);
  }
  @Patch("connections/:id/availability") @RequirePermissions("connections.update") availability(
    @CurrentUser() c: AuthenticatedUser,
    @Param("id") id: string,
    @Body() body: { enabled: boolean },
  ) {
    return this.connections.availability(c, id, body?.enabled);
  }
  @Post("connections/:id/verify") @RequirePermissions("connections.update") verify(
    @CurrentUser() c: AuthenticatedUser,
    @Param("id") id: string,
  ) {
    return this.connections.verify(c, id);
  }
  @Post("connections/:id/login") @RequirePermissions("connections.update") login(
    @CurrentUser() c: AuthenticatedUser,
    @Param("id") id: string,
  ) {
    return this.connections.startLogin(c, id);
  }
  @Get("connections/:id/templates") @RequirePermissions("messages.send") async templates(
    @CurrentUser() c: AuthenticatedUser,
    @Param("id") id: string,
    @Query("after") after?: string,
  ) {
    await this.store.context(c);
    await this.store.binding(c, id);
    if (after && after.length > 2048) throw new BadRequestException("Página inválida.");
    const { client } = await this.runtime.load(c.tenantId, id);
    return approvedTemplates(await client.templates(after));
  }
  @Post("conversations/:id/template") @RequirePermissions("messages.send") async send(
    @CurrentUser() c: AuthenticatedUser,
    @Param("id") id: string,
    @Body() body: { name: string; language: string; parameters: string[]; clientMessageId: string },
  ) {
    await this.store.context(c);
    if (
      !body ||
      typeof body.clientMessageId !== "string" ||
      !body.clientMessageId ||
      body.clientMessageId.length > 100
    )
      throw new BadRequestException("Identificador de envio obrigatório.");
    const conversation = await this.store.db.conversation.findFirst({
      where: {
        AND: [{ id, tenantId: c.tenantId, archivedAt: null }, conversationVisibilityWhere(c)],
      },
      select: { connectionId: true },
    });
    if (!conversation?.connectionId) throw new BadRequestException("Conversa indisponível.");
    await this.store.binding(c, conversation.connectionId);
    const { client, binding } = await this.runtime.load(c.tenantId, conversation.connectionId);
    let after: string | undefined;
    let template;
    for (let page = 0; page < 10; page++) {
      const catalog = approvedTemplates(await client.templates(after));
      template = catalog.templates.find(
        (t) => t.name === body.name && t.language === body.language,
      );
      if (template || !catalog.after) break;
      after = catalog.after;
    }
    if (!template) throw new BadRequestException("Modelo aprovado não encontrado.");
    const prepared = prepareMetaTemplate(template, body.parameters, {
      appKey: binding.app_key,
      phoneId: binding.phone_id,
      revision: binding.revision,
    });
    return this.outbound.sendText(
      id,
      { content: prepared.rendered, clientMessageId: body.clientMessageId },
      c,
      prepared,
    );
  }
}
@Controller("messaging/meta/oauth")
export class MetaOAuthCallbackController {
  constructor(@Inject(MetaConnectionService) private readonly connections: MetaConnectionService) {}
  @Get("callback") async callback(
    @Query("state") state: string,
    @Query("code") code: string,
    @Res() res: Response,
  ) {
    let ok = false;
    try {
      await this.connections.finishLogin(state, code);
      ok = true;
    } catch {
      // OAuth errors are deliberately reduced to the failed redirect; never expose provider secrets.
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.redirect(303, `/cadastros/instancias?meta=${ok ? "connected" : "failed"}`);
  }
}
