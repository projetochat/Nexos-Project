import { GroupCallService } from "./group/group-call.service";
import {
  Body,
  Header,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import {
  IsBoolean,
  IsInt,
  Min,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from "class-validator";
import type { Request, Response } from "express";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../auth/permissions.guard";
import { RequirePermissions } from "../auth/permissions.decorator";
import { NativeCallService } from "./native-call.service";
class CreateCallDto {
  @IsOptional() @IsBoolean() sendInvite?: boolean;
  @IsOptional() @IsString() @MaxLength(100) requestToken?: string;
  @IsString() conversationId!: string;
  @IsIn(["AUDIO", "VIDEO"]) mode!: "AUDIO" | "VIDEO";
}
class InviteCallDto {
  @IsOptional() @IsUUID() attemptId?: string;
  @IsString() @MaxLength(100) token!: string;
}
class RequestAdmissionDto {
  @IsString() @MaxLength(100) requestToken!: string;
}
class AdmissionDecisionDto {
  @IsBoolean() accepted!: boolean;
  @IsInt() @Min(1) revision!: number;
}
class SignalDto {
  @IsObject() signal!: Record<string, unknown>;
}
class JoinCallDto {
  @IsOptional() @IsIn(["joined", "connected"]) state?: "joined" | "connected";
}
@Controller("chat/calls")
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions("conversations.read", "messages.send", "chat.calls.create")
export class NativeCallController {
  constructor(
    @Inject(NativeCallService) private readonly calls: NativeCallService,
    @Inject(GroupCallService) private readonly group: GroupCallService,
  ) {}
  @Header("Cache-Control", "no-store")
  @Get("capabilities")
  capabilities(@CurrentUser() current: AuthenticatedUser) {
    return {
      ...this.calls.capabilities(),
      ...this.group.capabilities(),
      canConfigureTranscription: current.permissions?.includes("settings.manage") ?? false,
    };
  }
  @Header("Cache-Control", "no-store")
  @Post()
  create(@Body() body: CreateCallDto, @CurrentUser() current: AuthenticatedUser) {
    return this.group.capabilities().groupEnabled
      ? this.group.create(
          body.conversationId,
          "VIDEO",
          current,
          body.requestToken ?? "",
          body.sendInvite !== false,
        )
      : body.sendInvite === false
        ? this.calls.create(body.conversationId, "VIDEO", current, body.requestToken)
        : this.calls.createAndInvite(body.conversationId, "VIDEO", current, body.requestToken);
  }
  @Header("Cache-Control", "no-store")
  @Get("current")
  async current(
    @Query("conversationId") conversationId: string | undefined,
    @CurrentUser() current: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    const room = await this.calls.currentHostCall(current, conversationId);
    if (!room) response.status(204);
    return room;
  }
  @Header("Cache-Control", "no-store")
  @Get(":id")
  state(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.calls.hostState(id, current);
  }
  @Header("Cache-Control", "no-store")
  @Post(":id/invite")
  invite(
    @Param("id") id: string,
    @Body() body: InviteCallDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.calls.invite(id, body.token, current, body.attemptId);
  }
  @Header("Cache-Control", "no-store")
  @Post(":id/join")
  join(
    @Param("id") id: string,
    @Body() body: JoinCallDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.calls.hostJoin(id, current, body.state === "connected");
  }
  @Header("Cache-Control", "no-store")
  @Get(":id/signals")
  signals(
    @Param("id") id: string,
    @Query("after") after: string | undefined,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.calls.hostSignals(id, current, after);
  }
  @Header("Cache-Control", "no-store")
  @Post(":id/signals")
  signal(
    @Param("id") id: string,
    @Body() body: SignalDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.calls.hostSignal(id, current, body.signal);
  }
  @Header("Cache-Control", "no-store")
  @Post(":id/admission")
  decide(
    @Param("id") id: string,
    @Body() body: AdmissionDecisionDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.calls.decideAdmission(id, current, body.accepted, body.revision);
  }
  @Header("Cache-Control", "no-store")
  @Post(":id/end")
  end(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.calls.hostEnd(id, current);
  }
}
@Controller("public/calls")
export class NativeCallPublicController {
  constructor(@Inject(NativeCallService) private readonly calls: NativeCallService) {}
  private admission(req: Request, res: Response, id: string, authorization: string | undefined) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    this.calls.limit(req.ip ?? "unknown", id, authorization ?? "");
    return (authorization ?? "").replace(/^Bearer /, "");
  }
  @Header("Cache-Control", "no-store")
  @Post("resolve")
  resolve(
    @Body() body: InviteCallDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.admission(req, res, "resolve", body.token);
    return this.calls.resolveInvitation(body.token);
  }
  @Header("Cache-Control", "no-store")
  @Get(":id")
  state(
    @Param("id") id: string,
    @Headers("authorization") auth: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.calls.guestState(id, this.admission(req, res, id, auth));
  }
  @Header("Cache-Control", "no-store")
  @Post(":id/request")
  request(
    @Param("id") id: string,
    @Headers("authorization") auth: string | undefined,
    @Body() body: RequestAdmissionDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.calls.requestAdmission(id, this.admission(req, res, id, auth), body.requestToken);
  }
  @Header("Cache-Control", "no-store")
  @Post(":id/join")
  join(
    @Param("id") id: string,
    @Headers("authorization") auth: string | undefined,
    @Body() body: JoinCallDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.calls.guestJoin(id, this.admission(req, res, id, auth), body.state === "connected");
  }
  @Header("Cache-Control", "no-store")
  @Get(":id/signals")
  signals(
    @Param("id") id: string,
    @Headers("authorization") auth: string | undefined,
    @Query("after") after: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.calls.guestSignals(id, this.admission(req, res, id, auth), after);
  }
  @Header("Cache-Control", "no-store")
  @Post(":id/signals")
  signal(
    @Param("id") id: string,
    @Headers("authorization") auth: string | undefined,
    @Body() body: SignalDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.calls.guestSignal(id, this.admission(req, res, id, auth), body.signal);
  }
  @Header("Cache-Control", "no-store")
  @Post(":id/end")
  end(
    @Param("id") id: string,
    @Headers("authorization") auth: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.calls.guestEnd(id, this.admission(req, res, id, auth));
  }
}
