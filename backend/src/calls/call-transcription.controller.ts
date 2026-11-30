import {
  Body,
  Header,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { IsBoolean, IsOptional, IsIn, IsInt, IsString, Max, MaxLength, Min } from "class-validator";
import type { Request, Response } from "express";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../auth/permissions.guard";
import { RequirePermissions } from "../auth/permissions.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { CallTranscriptionService } from "./call-transcription.service";
import { NativeCallService } from "./native-call.service";
export class DecisionDto {
  @IsBoolean() enabled!: boolean;
}
class ConfigDto extends DecisionDto {
  @IsOptional() @IsIn(["NATIVE", "OPENAI"]) provider?: string;
  @IsOptional() @IsString() @MaxLength(36) connectionId?: string;
  @IsOptional() @IsString() @MaxLength(80) model?: string;
  @IsIn(["pt", "en", "es", "auto"]) language!: "pt" | "en" | "es" | "auto";
  @IsBoolean() automatic!: boolean;
  @IsInt() @Min(1) @Max(365) retentionDays!: number;
}
export class ChunkDto {
  @IsInt() @Min(1) @Max(720) sequence!: number;
  @IsInt() @Min(0) @Max(3600000) startMs!: number;
  @IsInt() @Min(1) @Max(3615000) endMs!: number;
  @IsString() @MaxLength(40) mimeType!: string;
  @IsString() @MaxLength(700000) data!: string;
}
@Controller("chat/calls/transcription-settings")
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions("settings.manage", "conversations.read")
export class CallTranscriptionSettingsController {
  constructor(
    @Inject(CallTranscriptionService) private readonly service: CallTranscriptionService,
  ) {}
  @Header("Cache-Control", "no-store")
  @Get()
  get(@CurrentUser() u: AuthenticatedUser) {
    return this.service.configuration(u.tenantId);
  }
  @Header("Cache-Control", "no-store")
  @Post()
  save(@CurrentUser() u: AuthenticatedUser, @Body() body: ConfigDto) {
    return this.service.configure(u.tenantId, body);
  }
}
@Controller("chat/calls/:id/transcription")
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions("conversations.read", "messages.send", "chat.calls.create")
export class CallTranscriptionController {
  constructor(
    @Inject(CallTranscriptionService) private readonly service: CallTranscriptionService,
  ) {}
  @Header("Cache-Control", "no-store")
  @Get()
  get(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.service.status(id, { current });
  }
  @Header("Cache-Control", "no-store")
  @Post("request")
  request(
    @Param("id") id: string,
    @CurrentUser() current: AuthenticatedUser,
    @Body() body: DecisionDto,
  ) {
    return this.service.request(id, current, body.enabled);
  }
  @Header("Cache-Control", "no-store")
  @Post("consent")
  consent(
    @Param("id") id: string,
    @CurrentUser() current: AuthenticatedUser,
    @Body() body: DecisionDto,
  ) {
    return this.service.consent(id, { current }, body.enabled);
  }
  @Header("Cache-Control", "no-store")
  @Post("chunks")
  chunk(
    @Param("id") id: string,
    @CurrentUser() current: AuthenticatedUser,
    @Body() body: ChunkDto,
  ) {
    return this.service.chunk(id, { current }, body);
  }
}
@Controller("public/calls/:id/transcription")
export class CallTranscriptionPublicController {
  constructor(
    @Inject(CallTranscriptionService) private readonly service: CallTranscriptionService,
    @Inject(NativeCallService) private readonly calls: NativeCallService,
  ) {}
  private access(id: string, auth: string | undefined, req: Request, res: Response) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    this.calls.limit(req.ip ?? "unknown", id, auth ?? "");
    return { token: (auth ?? "").replace(/^Bearer /, "") };
  }
  @Header("Cache-Control", "no-store")
  @Get()
  get(
    @Param("id") id: string,
    @Headers("authorization") auth: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.service.status(id, this.access(id, auth, req, res));
  }
  @Header("Cache-Control", "no-store")
  @Post("consent")
  consent(
    @Param("id") id: string,
    @Headers("authorization") auth: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: DecisionDto,
  ) {
    return this.service.consent(id, this.access(id, auth, req, res), body.enabled);
  }
  @Header("Cache-Control", "no-store")
  @Post("chunks")
  chunk(
    @Param("id") id: string,
    @Headers("authorization") auth: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: ChunkDto,
  ) {
    return this.service.chunk(id, this.access(id, auth, req, res), body);
  }
}
@Controller("conversations/:conversationId/calls")
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions("conversations.read")
export class CallHistoryController {
  constructor(
    @Inject(CallTranscriptionService) private readonly service: CallTranscriptionService,
  ) {}
  @Header("Cache-Control", "no-store")
  @Get()
  list(@Param("conversationId") c: string, @CurrentUser() current: AuthenticatedUser) {
    return this.service.history(c, current);
  }
  @Header("Cache-Control", "no-store")
  @Get(":id")
  get(
    @Param("conversationId") c: string,
    @Param("id") id: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.service.historicalTranscript(c, id, current);
  }
  @Get(":id/export")
  @RequirePermissions("conversations.read", "conversations.export")
  async export(
    @Param("conversationId") c: string,
    @Param("id") id: string,
    @CurrentUser() current: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const { room, chunks } = await this.service.historicalTranscript(c, id, current);
    const text = [
      "Chamada TRIXUS",
      room.createdAt.toISOString(),
      `${room.hostName} / ${room.guestName}`,
      "Transcrição automática; pode conter erros.",
      "",
      ...chunks.map(
        (chunk) =>
          `${Math.floor(chunk.start_ms / 60000)
            .toString()
            .padStart(2, "0")}:${Math.floor((chunk.start_ms / 1000) % 60)
            .toString()
            .padStart(
              2,
              "0",
            )} — ${chunk.speakerName ?? (chunk.speaker === "HOST" ? room.hostName : room.guestName)}: ${chunk.content ?? (chunk.status === "EXPIRED" ? "Conteúdo removido pela política de retenção." : (chunk.error ?? "Processamento pendente."))}`,
      ),
    ].join("\n");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="transcricao-chamada.txt"');
    res.send(text);
  }
}
