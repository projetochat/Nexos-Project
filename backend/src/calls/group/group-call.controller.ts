import { GroupCallTranscriptionService } from "./group-call-transcription.service";
import { DecisionDto, ChunkDto } from "../call-transcription.controller";
import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Inject,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { IsBoolean, IsIn, IsInt, IsString, MaxLength, Min } from "class-validator";
import type { Request, Response } from "express";
import type { AuthenticatedUser } from "../../auth/auth.types";
import { CurrentUser } from "../../auth/current-user.decorator";
import { JwtAuthGuard } from "../../auth/jwt-auth.guard";
import { PermissionsGuard } from "../../auth/permissions.guard";
import { RequirePermissions } from "../../auth/permissions.decorator";
import { NativeCallService } from "../native-call.service";
import { GroupCallService } from "./group-call.service";
class CreateGroupDto {
  @IsString() conversationId!: string;
  @IsString() @MaxLength(100) requestToken!: string;
  @IsIn(["VIDEO"]) mode!: "VIDEO";
}
class RequestGroupDto {
  @IsString() @MaxLength(100) requestToken!: string;
  @IsString() @MaxLength(80) name!: string;
}
class DecideGroupDto {
  @IsString() @MaxLength(36) participantId!: string;
  @IsInt() @Min(1) revision!: number;
  @IsBoolean() accepted!: boolean;
}
@Controller("chat")
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions("conversations.read", "messages.send", "chat.calls.create")
export class GroupCallController {
  constructor(
    @Inject(GroupCallService) private readonly group: GroupCallService,
    @Inject(GroupCallTranscriptionService)
    private readonly transcript: GroupCallTranscriptionService,
  ) {}
  @Get("group-calls/capabilities") @Header("Cache-Control", "no-store") capabilities() {
    return this.group.capabilities();
  }
  @Post("group-calls") @Header("Cache-Control", "no-store") create(
    @Body() body: CreateGroupDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.group.create(body.conversationId, "VIDEO", current, body.requestToken);
  }
  @Get("calls/:id/group") @Header("Cache-Control", "no-store") state(
    @Param("id") id: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.group.state(id, { current });
  }
  @Post("calls/:id/group/join") @Header("Cache-Control", "no-store") join(
    @Param("id") id: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.group.join(id, { current });
  }
  @Post("calls/:id/group/admission") @Header("Cache-Control", "no-store") decide(
    @Param("id") id: string,
    @Body() body: DecideGroupDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.group.decide(id, current, body.participantId, body.revision, body.accepted);
  }
  @Get("calls/:id/group/transcription") @Header("Cache-Control", "no-store") transcription(
    @Param("id") id: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.transcript.status(id, { current });
  }
  @Post("calls/:id/group/transcription/request")
  @Header("Cache-Control", "no-store")
  requestTranscript(
    @Param("id") id: string,
    @Body() body: DecisionDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.transcript.request(id, current, body.enabled);
  }
  @Post("calls/:id/group/transcription/consent") @Header("Cache-Control", "no-store") consent(
    @Param("id") id: string,
    @Body() body: DecisionDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.transcript.consent(id, { current }, body.enabled);
  }
  @Post("calls/:id/group/transcription/chunks") @Header("Cache-Control", "no-store") chunk(
    @Param("id") id: string,
    @Body() body: ChunkDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.transcript.chunk(id, { current }, body);
  }
  @Post("calls/:id/group/end") @Header("Cache-Control", "no-store") end(
    @Param("id") id: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.group.end(id, current);
  }
}
@Controller("public/calls")
export class GroupCallPublicController {
  constructor(
    @Inject(GroupCallService) private readonly group: GroupCallService,
    @Inject(NativeCallService) private readonly calls: NativeCallService,
    @Inject(GroupCallTranscriptionService)
    private readonly transcript: GroupCallTranscriptionService,
  ) {}
  private token(req: Request, res: Response, id: string, auth: string | undefined) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    this.calls.limit(req.ip ?? "unknown", id, auth ?? "");
    return (auth ?? "").replace(/^Bearer /, "");
  }
  @Get(":id/group") state(
    @Param("id") id: string,
    @Headers("authorization") auth: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.group.state(id, { token: this.token(req, res, id, auth) });
  }
  @Post(":id/group/request") request(
    @Param("id") id: string,
    @Body() body: RequestGroupDto,
    @Headers("authorization") auth: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.group.request(id, this.token(req, res, id, auth), body.requestToken, body.name);
  }
  @Post(":id/group/join") join(
    @Param("id") id: string,
    @Headers("authorization") auth: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.group.join(id, { token: this.token(req, res, id, auth) });
  }
  @Get(":id/group/transcription") transcription(
    @Param("id") id: string,
    @Headers("authorization") auth: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.transcript.status(id, { token: this.token(req, res, id, auth) });
  }
  @Post(":id/group/transcription/consent") consent(
    @Param("id") id: string,
    @Body() body: DecisionDto,
    @Headers("authorization") auth: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.transcript.consent(id, { token: this.token(req, res, id, auth) }, body.enabled);
  }
  @Post(":id/group/transcription/chunks") chunk(
    @Param("id") id: string,
    @Body() body: ChunkDto,
    @Headers("authorization") auth: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.transcript.chunk(id, { token: this.token(req, res, id, auth) }, body);
  }
  @Post(":id/group/leave") leave(
    @Param("id") id: string,
    @Headers("authorization") auth: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.group.leave(id, { token: this.token(req, res, id, auth) });
  }
}
