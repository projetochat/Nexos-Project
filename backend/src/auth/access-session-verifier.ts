import { Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { PrismaService } from "../prisma/prisma.service";
import type { JwtPayload } from "./auth.types";
import { TokenCodec } from "./token-codec";
import { resolveRootTenantRegistry } from "./root-tenant-registry";

/** Passive access verification. No login, credential writes or token issuance. */
@Injectable()
export class AccessSessionVerifier {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(JwtService) private readonly jwt: JwtService,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}

  async verifyToken(token: string, secretName: "JWT_SECRET" | "JWT_REFRESH_SECRET") {
    return new TokenCodec(this.jwt, this.config).verify(token, secretName);
  }

  async assertAccessSession(payload: JwtPayload) {
    this.assertSurfaceClaims(payload);
    // Tokens issued before this migration have no sid. They receive only the
    // remainder of their existing 15-minute access lifetime and cannot refresh.
    if (!payload.sid) {
      if (payload.parentSessionId) throw new UnauthorizedException("Sessão expirada.");
      return;
    }
    await this.assertPersistedSession(payload);
    if (payload.portalAccessId) await this.assertActivePortalContext(payload);
  }

  assertSurfaceClaims(payload: JwtPayload) {
    const validPlatform =
      payload.surface === "platform" &&
      payload.aud === "trixus-platform" &&
      !payload.tenantId &&
      !payload.membershipId &&
      !payload.parentSessionId &&
      payload.platformRole !== "USER";
    const validTenant =
      payload.surface === "tenant" &&
      payload.aud === "trixus-tenant" &&
      Boolean(payload.tenantId) &&
      Boolean(payload.membershipId);
    if (!validPlatform && !validTenant) {
      throw new UnauthorizedException("Superfície de autenticação inválida.");
    }
  }

  async assertPersistedSession(payload: JwtPayload) {
    const session: { id: string; parentSessionId?: string | null } | null =
      await this.prisma.authSession.findFirst({
        where: {
          id: payload.sid,
          userId: payload.sub,
          tenantId: payload.tenantId || null,
          membershipId: payload.membershipId || null,
          portalAccessId: payload.portalAccessId ?? null,
          impersonationSessionId: payload.impersonationSessionId ?? null,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: payload.parentSessionId ? { id: true, parentSessionId: true } : { id: true },
      });
    if (!session) throw new UnauthorizedException("Sessão expirada.");
    if (payload.parentSessionId) {
      const { tenantId: rootId } = await resolveRootTenantRegistry(this.config, this.prisma);
      if (
        session.parentSessionId !== payload.parentSessionId ||
        payload.surface !== "tenant" ||
        payload.tenantId !== rootId ||
        payload.portalAccessId ||
        payload.impersonationSessionId
      ) {
        throw new UnauthorizedException("Contexto operacional inválido.");
      }
      const parent = await this.prisma.authSession.findFirst({
        where: {
          id: payload.parentSessionId,
          userId: payload.sub,
          tenantId: null,
          membershipId: null,
          portalAccessId: null,
          impersonationSessionId: null,
          parentSessionId: null,
          revokedAt: null,
          expiresAt: { gt: new Date() },
          user: { status: "ACTIVE", platformRole: { not: "USER" } },
        },
        select: { id: true },
      });
      if (!parent) throw new UnauthorizedException("Sessão central expirada.");
    }
  }

  async assertActivePortalContext(payload: JwtPayload) {
    const access = await this.prisma.customerPortalAccess.findFirst({
      where: {
        id: payload.portalAccessId,
        tenantId: payload.tenantId,
        membershipId: payload.membershipId,
        active: true,
        contact: { active: true, archivedAt: null },
        customer: { status: "ACTIVE", archivedAt: null },
        branch: { status: "ACTIVE", archivedAt: null },
        OR: [{ accessProfile: "FULL_ACCESS" }, { department: { active: true, archivedAt: null } }],
      },
      select: { id: true },
    });
    if (!access) throw new UnauthorizedException("Acesso ao Portal do Cliente inativo.");
  }
}
