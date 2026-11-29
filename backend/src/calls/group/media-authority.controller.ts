import {
  Body,
  Controller,
  Header,
  Inject,
  Param,
  Post,
  Req,
  ForbiddenException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHmac, timingSafeEqual } from "node:crypto";
import { IsBoolean, IsString, MaxLength } from "class-validator";
import type { Request } from "express";
import { GroupCallService } from "./group-call.service";
class MediaAuthorityDto {
  @IsString() @MaxLength(12000) token!: string;
  @IsBoolean() established!: boolean;
}
/** Private SFU gateway authority. It never accepts a tenant, membership or participant identity from a browser. */
@Controller("internal/calls")
export class CallMediaAuthorityController {
  private readonly nonces = new Map<string, number>();
  constructor(
    @Inject(GroupCallService) private readonly calls: GroupCallService,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}
  @Post(":id/media-authority") @Header("Cache-Control", "no-store") authorize(
    @Param("id") id: string,
    @Body() body: MediaAuthorityDto,
    @Req() request: Request,
  ) {
    const secret = this.config.get<string>("TRIXUS_CALLS_MEDIA_GATEWAY_SECRET") ?? "",
      timestamp = request.header("x-trixus-time") ?? "",
      nonce = request.header("x-trixus-nonce") ?? "",
      signature = request.header("x-trixus-signature") ?? "",
      now = Date.now();
    if (
      secret.length < 32 ||
      !/^\d{13}$/.test(timestamp) ||
      Math.abs(now - Number(timestamp)) > 15000 ||
      !/^[a-f0-9]{32}$/.test(nonce) ||
      !/^[a-f0-9]{64}$/.test(signature)
    )
      throw new ForbiddenException("Gateway inválido.");
    const canonical = JSON.stringify({
        id,
        token: body.token,
        established: body.established,
        timestamp,
        nonce,
      }),
      expected = createHmac("sha256", secret).update(canonical).digest(),
      received = Buffer.from(signature, "hex");
    if (
      received.length !== expected.length ||
      !timingSafeEqual(received, expected) ||
      this.nonces.has(nonce)
    )
      throw new ForbiddenException("Gateway inválido.");
    for (const [key, time] of this.nonces) if (now - time > 30000) this.nonces.delete(key);
    if (this.nonces.size >= 10000) throw new ForbiddenException("Gateway ocupado.");
    this.nonces.set(nonce, now);
    return this.calls.mediaAuthority(id, body.token, body.established);
  }
}
