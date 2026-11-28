import { Controller, Get, Post, Param, Inject, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../auth/permissions.guard";
import { RequirePermissions } from "../auth/permissions.decorator";
import { AudioTranscriptionService } from "./audio-transcription.service";
@Controller("conversations/:conversationId/messages/:messageId/transcription")
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions("conversations.read")
export class AudioTranscriptionController {
  constructor(
    @Inject(AudioTranscriptionService) private readonly service: AudioTranscriptionService,
  ) {}
  @Get() status(
    @Param("conversationId") c: string,
    @Param("messageId") m: string,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.service.status(c, m, u);
  }
  @Post() start(
    @Param("conversationId") c: string,
    @Param("messageId") m: string,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.service.start(c, m, u);
  }
}
