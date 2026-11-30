import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
  HttpException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../prisma/prisma.service";
import { NativeCall, Prisma } from "../generated/prisma";
import type { AuthenticatedUser } from "../auth/auth.types";
import { assertRoutingSendAccess } from "../conversations/conversation-routing-access";
import { MessagesService } from "../conversations/messages.service";
import { moduleAwarePermissions } from "../auth/effective-permissions";
import {
  roleChatScopes,
  roleConnectionIds,
  roleChatDepartmentIds,
} from "../auth/connection-access";
import { assertProductConnectionUse } from "../platform/product-connection-license.service";
import {
  CALL_INVITE_MS,
  CALL_MAX_MS,
  callToken,
  callTokenHash,
  callSignal,
  callPublicUrl,
  turnCredentials,
  validCallToken,
  validInvitationToken,
  protocolInvitationId,
  protocolInvitationToken,
  sameInvitationToken,
  safeCallLogo,
} from "./native-call-policy";
type Role = "HOST" | "GUEST";
type Db = Prisma.TransactionClient;
@Injectable()
export class NativeCallService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private sweeping = false;
  private readonly hits = new Map<string, { at: number; count: number }>();
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(MessagesService) private readonly messages: MessagesService,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}
  onModuleInit() {
    if (this.enabled())
      this.timer = setInterval(() => {
        void this.sweep().catch(() => undefined);
      }, 30_000);
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }
  private enabled() {
    return this.config.get<string>("TRIXUS_NATIVE_CALLS_ENABLED") === "true";
  }
  private url() {
    return callPublicUrl(this.config.get<string>("TRIXUS_CALLS_PUBLIC_URL") ?? "");
  }
  capabilities() {
    let origin = "",
      publicReady = false;
    try {
      const u = this.url();
      origin = u.origin;
      publicReady =
        u.protocol === "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
    } catch {
      /* Preserve the existing fallback when this operation fails. */
    }
    return {
      enabled: this.enabled() && !!origin,
      publicReady,
      relayReady: this.turnUrls().length > 0 && this.turnSecret().length >= 32,
      maxParticipants: 2,
      recording: false,
    };
  }
  private assertEnabled() {
    if (!this.capabilities().enabled)
      throw new ServiceUnavailableException(
        "Chamadas nativas ainda não foram habilitadas neste ambiente.",
      );
  }
  private turnUrls() {
    return (this.config.get<string>("TRIXUS_CALLS_TURN_URLS") ?? "")
      .split(",")
      .map((x) => x.trim())
      .filter((x) => x && /^(turn|turns):[^\s/@]+(?::\d+)?(?:\?transport=(?:udp|tcp))?$/.test(x));
  }
  private turnSecret() {
    return this.config.get<string>("TRIXUS_CALLS_TURN_SECRET") ?? "";
  }
  private ice(room: NativeCall, role: Role) {
    const iceServers: Array<{ urls: string[]; username?: string; credential?: string }> = [];
    const stun = (this.config.get<string>("TRIXUS_CALLS_STUN_URLS") ?? "")
      .split(",")
      .map((x) => x.trim())
      .filter((x) => /^stun:[^\s/@]+$/.test(x));
    if (stun.length) iceServers.push({ urls: stun });
    if (this.turnUrls().length && this.turnSecret().length >= 32)
      iceServers.push({
        urls: this.turnUrls(),
        ...turnCredentials(this.turnSecret(), room.id, role, room.expiresAt),
      });
    return iceServers;
  }
  limit(ip: string, id: string, authorization: string) {
    const now = Date.now();
    if (this.hits.size > 10000)
      for (const [k, v] of this.hits) if (now - v.at > 60_000) this.hits.delete(k);
    if (this.hits.size > 10000) throw new HttpException("Aguarde e tente novamente.", 429);
    for (const key of ["ip:" + ip, "call:" + id + ":" + callTokenHash(authorization)]) {
      const v = this.hits.get(key);
      if (!v || now - v.at >= 60_000) this.hits.set(key, { at: now, count: 1 });
      else if (++v.count > (key.startsWith("ip:") ? 600 : 240))
        throw new HttpException("Muitas requisições de chamada. Aguarde.", 429);
    }
  }
  private async admission(tx: Db, room: NativeCall) {
    const rows = await tx.$queryRaw<
      Array<{
        connection_id: string;
        protocol: string | null;
        instance_name: string;
        logo_url: string | null;
        decision: string;
        revision: number;
        request_token_hash: string | null;
        transport: string;
      }>
    >`SELECT transport,connection_id,protocol,instance_name,logo_url,decision,revision,request_token_hash FROM trixus_chat_workspace.call_admissions WHERE tenant_id=${room.tenantId} AND call_id=${room.id}`;
    if (!rows[0]) throw new NotFoundException("Sessão de chamada indisponível.");
    return rows[0];
  }
  private async present(tx: Db, room: NativeCall, role: Role) {
    const admission = await this.admission(tx, room);
    const logoUrl = safeCallLogo(admission.logo_url, this.url().href);
    return {
      ...this.view(room, role),
      transport: admission.transport,
      iceServers:
        role === "HOST" || (admission.decision === "APPROVED" && room.guestJoinedAt)
          ? this.view(room, role).iceServers
          : [],
      admission: admission.decision,
      admissionRevision: admission.revision,
      instanceName: admission.instance_name,
      logoUrl,
      protocol: admission.protocol,
    };
  }
  private async freshHost(tx: Db, room: NativeCall): Promise<AuthenticatedUser> {
    const now = new Date();
    const session = await tx.authSession.findFirst({
      where: {
        id: room.hostSessionId,
        tenantId: room.tenantId,
        membershipId: room.hostMembershipId,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      select: {
        userId: true,
        parentSessionId: true,
        impersonationSessionId: true,
        createdAt: true,
      },
    });
    if (!session || session.impersonationSessionId)
      throw new ForbiddenException("Acesso à chamada encerrado.");
    if (
      session.parentSessionId &&
      !(await tx.authSession.findFirst({
        where: { id: session.parentSessionId, revokedAt: null, expiresAt: { gt: now } },
        select: { id: true },
      }))
    )
      throw new ForbiddenException("Acesso à chamada encerrado.");
    const m = await tx.tenantMembership.findFirst({
      where: {
        id: room.hostMembershipId,
        tenantId: room.tenantId,
        userId: session.userId,
        status: "ACTIVE",
        user: { status: "ACTIVE" },
        tenant: { status: { in: ["ACTIVE", "TRIAL"] } },
        role: { active: true, key: { not: "customer_portal" } },
      },
      select: {
        userId: true,
        roleId: true,
        role: {
          select: {
            key: true,
            active: true,
            metadata: true,
            permissions: { select: { permissionId: true } },
          },
        },
        tenant: { select: { featureOverrides: true, authRevokedAt: true } },
      },
    });
    if (!m || (m.tenant.authRevokedAt && session.createdAt < m.tenant.authRevokedAt))
      throw new ForbiddenException("Acesso à chamada encerrado.");
    const permissions = await moduleAwarePermissions(
      tx,
      room.tenantId,
      m.tenant.featureOverrides,
      m.role,
      room.hostMembershipId,
    );
    if (
      !permissions.includes("conversations.read") ||
      !permissions.includes("messages.send") ||
      !permissions.includes("chat.calls.create")
    )
      throw new ForbiddenException("Acesso à chamada encerrado.");
    const current: AuthenticatedUser = {
      tenantId: room.tenantId,
      userId: m.userId,
      membershipId: room.hostMembershipId,
      roleId: m.roleId,
      roleKey: m.role.key,
      platformRole: "USER",
      surface: "tenant",
      sid: room.hostSessionId,
      permissions,
      connectionIds: roleConnectionIds(m.role),
      chatDepartmentIds: roleChatDepartmentIds(m.role),
      chatScopes: roleChatScopes(m.role),
    };
    const conversation = await this.messages.findVisibleConversation(
      tx,
      room.conversationId,
      current,
    );
    if (conversation.status !== "EM_ANDAMENTO" || !conversation.connectionId)
      throw new ForbiddenException("O atendimento não está ativo.");
    const binding = await this.admission(tx, room);
    if (
      conversation.connectionId !== binding.connection_id ||
      conversation.contactId !== room.contactId ||
      conversation.protocol !== binding.protocol
    )
      throw new ForbiddenException("O contexto do atendimento mudou. Inicie uma nova chamada.");
    await assertRoutingSendAccess(tx, room.tenantId, room.conversationId, room.hostMembershipId);
    await assertProductConnectionUse(tx, room.tenantId, conversation.connectionId, "chat");
    return current;
  }
  private async lock(tx: Db, id: string) {
    if (!/^[a-f0-9-]{36}$/i.test(id)) throw new NotFoundException("Chamada indisponível.");
    await tx.$queryRaw`SELECT id FROM native_calls WHERE id=${id} FOR UPDATE`;
    const room = await tx.nativeCall.findUnique({ where: { id } });
    if (!room) throw new NotFoundException("Chamada indisponível.");
    return room;
  }
  private async host(tx: Db, id: string, current: AuthenticatedUser) {
    const room = await this.lock(tx, id);
    if (
      room.tenantId !== current.tenantId ||
      room.hostMembershipId !== current.membershipId ||
      room.hostSessionId !== current.sid
    )
      throw new NotFoundException("Chamada indisponível.");
    await this.freshHost(tx, room);
    return room;
  }
  private async protocolInvitation(tx: Db, room: NativeCall) {
    const binding = await this.admission(tx, room);
    const rows = await tx.$queryRaw<
      Array<{ id: string; inviteTokenHash: string }>
    >`SELECT n.id,n."inviteTokenHash" FROM public.native_calls n JOIN trixus_chat_workspace.call_admissions a ON a.call_id=n.id AND a.tenant_id=n."tenantId" WHERE n."tenantId"=${room.tenantId} AND n."conversationId"=${room.conversationId} AND a.protocol IS NOT DISTINCT FROM ${binding.protocol} ORDER BY n."createdAt",n.id LIMIT 1`;
    const first = rows[0];
    if (!first) throw new NotFoundException("Convite indisponível.");
    const token = protocolInvitationToken(
      first.id,
      first.inviteTokenHash,
      JSON.stringify([room.tenantId, room.conversationId, binding.protocol, first.id]),
    );
    return {
      token,
      url: new URL(
        `/chamada/${encodeURIComponent(binding.protocol || room.conversationId)}/${token}`,
        this.url(),
      ).href,
    };
  }
  async isProtocolInvitation(tx: Db, room: NativeCall, token: string) {
    return (
      protocolInvitationId(token) !== null &&
      sameInvitationToken(token, (await this.protocolInvitation(tx, room)).token)
    );
  }
  private async guest(tx: Db, id: string, token: string, sessionOnly = false) {
    if (!validInvitationToken(token)) throw new NotFoundException("Convite inválido ou expirado.");
    const room = await this.lock(tx, id),
      h = callTokenHash(token),
      isSession = room.guestTokenHash === h;
    if (
      (!isSession &&
        (sessionOnly ||
          room.guestTokenHash ||
          (room.inviteTokenHash !== h && !(await this.isProtocolInvitation(tx, room, token))) ||
          room.inviteExpiresAt <= new Date())) ||
      room.endedAt ||
      room.expiresAt <= new Date()
    )
      throw new NotFoundException("Convite inválido ou expirado.");
    await this.freshHost(tx, room);
    return { room, isSession };
  }
  private async log(tx: Db, room: NativeCall, text: string) {
    // Only IDs are used by the history participant; no privileged synthetic session is created.
    const author = await tx.tenantMembership.findFirst({
      where: { id: room.hostMembershipId, tenantId: room.tenantId },
      select: { id: true },
    });
    await this.messages.createSystemMessage(
      tx,
      room.conversationId,
      { tenantId: room.tenantId, membershipId: author?.id } as AuthenticatedUser,
      `CHAMADA ${room.mode === "VIDEO" ? "DE VÍDEO" : "DE ÁUDIO"} — ${text} — Atendente: ${room.hostName}`,
      new Date(),
      { updateConversation: false },
    );
  }
  private view(room: NativeCall, role: Role) {
    return {
      id: room.id,
      mode: room.mode,
      status: room.status,
      hostName: room.hostName,
      guestName: room.guestName,
      inviteExpiresAt: room.inviteExpiresAt,
      expiresAt: room.expiresAt,
      hostJoined: !!room.hostJoinedAt,
      guestJoined: !!room.guestJoinedAt,
      hostJoinedAt: room.hostJoinedAt,
      startedAt: room.startedAt,
      endedAt: room.endedAt,
      endReason: room.endReason,
      iceServers: room.endedAt ? [] : this.ice(room, role),
      recording: false,
    };
  }
  private async active(tx: Db, room: NativeCall) {
    if (room.endedAt) return room;
    const now = new Date();
    if (room.expiresAt <= now || (!room.startedAt && room.inviteExpiresAt <= now))
      return this.finish(tx, room, room.startedAt ? "LIMIT" : "NO_ANSWER");
    return room;
  }
  private async finish(tx: Db, room: NativeCall, reason: string) {
    if (room.endedAt) return room;
    const endedAt = new Date(),
      status = room.startedAt
        ? "ENDED"
        : reason === "NO_ANSWER" && room.inviteMessageId
          ? "MISSED"
          : "CANCELLED";
    const updated = await tx.nativeCall.update({
      where: { id: room.id },
      data: {
        status,
        endedAt,
        endReason: reason,
        guestTokenHash:
          room.startedAt && ["HOST_ENDED", "GUEST_ENDED"].includes(reason)
            ? room.guestTokenHash
            : null,
      },
    });
    await tx.nativeCallSignal.updateMany({
      where: { tenantId: room.tenantId, callId: room.id },
      data: { payload: {} },
    });
    const seconds = room.startedAt
      ? Math.max(0, Math.round((endedAt.getTime() - room.startedAt.getTime()) / 1000))
      : 0;
    await this.log(
      tx,
      room,
      `${status === "MISSED" ? "NÃO ATENDIDA" : status === "CANCELLED" ? "CANCELADA" : "ENCERRADA"}. Duração: ${seconds}s`,
    );
    return updated;
  }
  async create(
    conversationId: string,
    mode: "AUDIO" | "VIDEO",
    current: AuthenticatedUser,
    requestToken?: string,
    transport: "P2P" | "SFU" = "P2P",
  ) {
    this.assertEnabled();
    if (!current.permissions?.includes("chat.calls.create"))
      throw new ForbiddenException("Sem permissão para fazer chamada de vídeo.");
    if (!current.sid || current.impersonationSessionId)
      throw new ForbiddenException("Use sua própria sessão para iniciar uma chamada.");
    if (requestToken && !validCallToken(requestToken))
      throw new BadRequestException("Identificador do convite inválido.");
    const token = requestToken ?? callToken();
    const room = await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"trixus:native-calls:" + current.tenantId},0))`;
      const c = await this.messages.findVisibleConversation(tx, conversationId, current, {
        contact: true,
      });
      if (c.status !== "EM_ANDAMENTO" || !c.connectionId)
        throw new BadRequestException("Inicie o atendimento antes de convidar para chamada.");
      await assertProductConnectionUse(tx, current.tenantId, c.connectionId, "chat");
      const retry = await tx.nativeCall.findFirst({
        where: {
          tenantId: current.tenantId,
          conversationId,
          inviteTokenHash: callTokenHash(token),
        },
      });
      if (retry) {
        if (
          retry.endedAt ||
          retry.mode !== mode ||
          (await this.admission(tx, retry)).transport !== transport
        )
          throw new ConflictException("Esse convite já foi utilizado. Prepare outro convite.");
        await this.host(tx, retry.id, current);
        return retry;
      }
      const old = await tx.nativeCall.findFirst({
        where: { tenantId: current.tenantId, conversationId, endedAt: null },
      });
      if (old) {
        const checked = await this.active(tx, old);
        if (!checked.endedAt)
          throw new ConflictException("Já existe uma chamada aberta neste atendimento.");
      }
      const max = Number(this.config.get("TRIXUS_CALLS_MAX_CONCURRENT") ?? 5);
      if (
        (await tx.nativeCall.count({
          where: {
            tenantId: current.tenantId,
            endedAt: null,
            expiresAt: { gt: new Date() },
            OR: [{ startedAt: { not: null } }, { inviteExpiresAt: { gt: new Date() } }],
          },
        })) >= Math.max(1, Math.min(20, max || 5))
      )
        throw new ConflictException(
          `Limite de ${Math.max(1, Math.min(20, max || 5))} chamadas simultâneas atingido.`,
        );
      const member = await tx.tenantMembership.findUnique({
        where: { id: current.membershipId },
        select: { presentationName: true },
      });
      const contact = await tx.contact.findFirst({
        where: { id: c.contactId, tenantId: current.tenantId },
        select: { name: true },
      });
      const now = Date.now();
      const created = await tx.nativeCall.create({
        data: {
          tenantId: current.tenantId,
          conversationId,
          contactId: c.contactId,
          hostMembershipId: current.membershipId,
          hostSessionId: current.sid!,
          hostName: member?.presentationName || "Atendente",
          guestName: contact?.name || "Contato",
          mode,
          inviteTokenHash: callTokenHash(token),
          inviteExpiresAt: new Date(now + CALL_INVITE_MS),
          expiresAt: new Date(now + CALL_MAX_MS),
        },
      });
      const instance = await tx.messagingConnection.findFirst({
        where: { id: c.connectionId, tenantId: current.tenantId },
        select: { name: true, logoUrl: true },
      });
      if (!instance) throw new BadRequestException("Instância indisponível.");
      await tx.$executeRaw`INSERT INTO trixus_chat_workspace.call_admissions(tenant_id,call_id,connection_id,protocol,instance_name,logo_url,transport) VALUES(${created.tenantId},${created.id},${c.connectionId},${c.protocol},${instance.name},${instance.logoUrl},${transport})`;
      await this.freshHost(tx, created);
      await this.log(tx, created, "SALA CRIADA. Aguardando contato");
      return created;
    });
    return {
      ...this.view(room, "HOST"),
      inviteToken: token,
      inviteUrl: (await this.db.$transaction((tx) => this.protocolInvitation(tx, room))).url,
      ...this.capabilities(),
    };
  }
  async createAndInvite(
    conversationId: string,
    mode: "AUDIO" | "VIDEO",
    current: AuthenticatedUser,
    requestToken?: string,
  ) {
    const created = await this.create(conversationId, mode, current, requestToken);
    try {
      const invite = await this.invite(created.id, created.inviteToken, current);
      return { ...created, inviteStatus: invite.status, inviteError: null };
    } catch {
      return {
        ...created,
        inviteStatus: "UNCONFIRMED",
        inviteError:
          "Não foi possível confirmar o envio do convite. Verifique o domínio HTTPS, o TURN e a conexão da instância. A sala continua disponível para encerramento ou nova tentativa com o mesmo convite.",
      };
    }
  }
  async resolveInvitation(token: string) {
    this.assertEnabled();
    if (!validInvitationToken(token)) throw new NotFoundException("Convite inválido ou expirado.");
    return this.db.$transaction(async (tx) => {
      const protocolId = protocolInvitationId(token);
      let candidate: { id: string } | null = null;
      if (protocolId) {
        const first = await tx.nativeCall.findUnique({ where: { id: protocolId } });
        if (first) {
          const binding = await this.admission(tx, first);
          const rows = await tx.$queryRaw<
            Array<{ id: string }>
          >`SELECT n.id FROM public.native_calls n JOIN trixus_chat_workspace.call_admissions a ON a.call_id=n.id AND a.tenant_id=n."tenantId" WHERE n."tenantId"=${first.tenantId} AND n."conversationId"=${first.conversationId} AND a.protocol IS NOT DISTINCT FROM ${binding.protocol} AND n."endedAt" IS NULL ORDER BY n."createdAt" DESC LIMIT 1`;
          candidate = rows[0] ?? null;
        }
      } else
        candidate = await tx.nativeCall.findUnique({
          where: { inviteTokenHash: callTokenHash(token) },
          select: { id: true },
        });
      if (!candidate) throw new NotFoundException("Convite inválido ou expirado.");
      const room = await this.lock(tx, candidate.id);
      if (
        room.endedAt ||
        room.inviteExpiresAt <= new Date() ||
        room.expiresAt <= new Date() ||
        (protocolId && !(await this.isProtocolInvitation(tx, room, token)))
      )
        throw new NotFoundException("Convite inválido ou expirado.");
      await this.freshHost(tx, room);
      return { id: room.id };
    });
  }
  async invite(id: string, token: string, current: AuthenticatedUser, attemptId?: string) {
    this.assertEnabled();
    if (
      attemptId !== undefined &&
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(attemptId)
    )
      throw new BadRequestException("Tentativa de envio inválida.");
    const caps = this.capabilities();
    const localLayout =
      this.config.get<string>("TRIXUS_ENVIRONMENT") === "local" &&
      this.config.get<string>("NODE_ENV") === "development" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(this.url().hostname);
    if ((!caps.publicReady || !caps.relayReady) && !localLayout)
      throw new BadRequestException(
        "Configure o domínio HTTPS e o TURN próprios antes de enviar convites a clientes.",
      );
    const room = await this.db.$transaction(async (tx) => {
      const r = await this.active(tx, await this.host(tx, id, current));
      if (
        r.endedAt ||
        r.inviteExpiresAt <= new Date() ||
        (token !== "" && (!validCallToken(token) || r.inviteTokenHash !== callTokenHash(token)))
      )
        throw new BadRequestException("Convite expirado.");
      return r;
    });
    const { url } = await this.db.$transaction((tx) => this.protocolInvitation(tx, room));
    // Existing outbox owns delivery and deduplication. A queued invite is not reported as sent.
    const message = await this.messages.sendText(
      room.conversationId,
      {
        content: `Convite para chamada ${room.mode === "VIDEO" ? "de vídeo" : "de áudio"} pelo TRIXUS.${localLayout ? "\nConvite de teste DEV para validação visual. O endereço local não é acessível ao destinatário." : ""}\nEntrar na chamada: ${url}\nLink exclusivo deste protocolo. Esta sessão de chamada expira em ${room.inviteExpiresAt.toISOString()}.`,
        clientMessageId: "native-call-invite:" + id + (attemptId ? ":" + attemptId : ""),
      },
      current,
    );
    await this.db.$transaction(async (tx) => {
      const r = await this.host(tx, id, current);
      if (!r.inviteMessageId) {
        await tx.nativeCall.update({ where: { id }, data: { inviteMessageId: message.id } });
        await this.log(tx, r, "CONVITE ENFILEIRADO para envio");
      }
    });
    return { messageId: message.id, status: "QUEUED" };
  }
  private async delivery(tx: Db, room: NativeCall) {
    if (room.inviteMessageId && !room.inviteLoggedAt) {
      const m = await tx.message.findFirst({
        where: { id: room.inviteMessageId, tenantId: room.tenantId },
        select: { status: true },
      });
      if (m && ["SENT", "DELIVERED", "READ"].includes(m.status)) {
        room = await tx.nativeCall.update({
          where: { id: room.id },
          data: { inviteLoggedAt: new Date() },
        });
        await this.log(tx, room, "CONVITE ENVIADO. Aguardando contato");
      }
    }
    return room;
  }
  async requestAdmission(id: string, token: string, requestToken: string) {
    if (!validCallToken(requestToken))
      throw new BadRequestException("Identificador de solicitação inválido.");
    return this.db.$transaction(async (tx) => {
      let room = await this.lock(tx, id);
      await this.freshHost(tx, room);
      if (room.endedAt || room.expiresAt <= new Date() || room.inviteExpiresAt <= new Date())
        throw new NotFoundException("Convite encerrado.");
      const admission = await this.admission(tx, room);
      if (
        room.guestTokenHash === callTokenHash(requestToken) &&
        ["REQUESTED", "APPROVED"].includes(admission.decision)
      )
        return { ...(await this.present(tx, room, "GUEST")), participantToken: requestToken };
      if (
        !validInvitationToken(token) ||
        (room.inviteTokenHash !== callTokenHash(token) &&
          !(await this.isProtocolInvitation(tx, room, token))) ||
        room.guestTokenHash ||
        admission.decision !== "INVITED"
      )
        throw new NotFoundException("Convite indisponível.");
      room = await tx.nativeCall.update({
        where: { id },
        data: { guestTokenHash: callTokenHash(requestToken) },
      });
      await tx.$executeRaw`UPDATE trixus_chat_workspace.call_admissions SET decision='REQUESTED',request_token_hash=${callTokenHash(requestToken)},requested_at=CURRENT_TIMESTAMP,revision=revision+1 WHERE tenant_id=${room.tenantId} AND call_id=${id}`;
      await this.log(tx, room, "CONTATO SOLICITOU PARTICIPAÇÃO");
      return { ...(await this.present(tx, room, "GUEST")), participantToken: requestToken };
    });
  }
  async decideAdmission(
    id: string,
    current: AuthenticatedUser,
    accepted: boolean,
    revision: number,
  ) {
    return this.db.$transaction(async (tx) => {
      let room = await this.active(tx, await this.host(tx, id, current));
      const admission = await this.admission(tx, room);
      if (room.endedAt || admission.decision !== "REQUESTED" || admission.revision !== revision)
        throw new ConflictException("A solicitação mudou ou foi encerrada.");
      await tx.$executeRaw`UPDATE trixus_chat_workspace.call_admissions SET decision=${accepted ? "APPROVED" : "REFUSED"},decided_at=CURRENT_TIMESTAMP,revision=revision+1 WHERE tenant_id=${room.tenantId} AND call_id=${id}`;
      await this.log(tx, room, accepted ? "PARTICIPAÇÃO AUTORIZADA" : "PARTICIPAÇÃO RECUSADA");
      if (!accepted) room = await this.finish(tx, room, "PARTICIPATION_REFUSED");
      return this.present(tx, room, "HOST");
    });
  }
  async currentHostCall(current: AuthenticatedUser, conversationId?: string) {
    if (!current.sid) return null;
    const found = await this.db.nativeCall.findFirst({
      where: {
        tenantId: current.tenantId,
        hostMembershipId: current.membershipId,
        hostSessionId: current.sid,
        ...(conversationId ? { conversationId } : {}),
        endedAt: null,
      },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    if (!found) return null;
    return this.db.$transaction(async (tx) => {
      const room = await this.active(tx, await this.host(tx, found.id, current));
      if (room.endedAt) return null;
      return {
        ...(await this.present(tx, room, "HOST")),
        conversationId: room.conversationId,
        inviteToken: "",
        inviteUrl: (await this.protocolInvitation(tx, room)).url,
        inviteStatus: room.inviteMessageId ? "QUEUED" : "UNCONFIRMED",
        inviteError: room.inviteMessageId
          ? null
          : "Convite ainda não confirmado. Retome o envio preparado ou encerre esta chamada.",
      };
    });
  }
  async hostState(id: string, current: AuthenticatedUser) {
    return this.db.$transaction(async (tx) =>
      this.present(
        tx,
        await this.delivery(tx, await this.active(tx, await this.host(tx, id, current))),
        "HOST",
      ),
    );
  }
  async guestState(id: string, token: string) {
    return this.db.$transaction(async (tx) => {
      const final = await this.lock(tx, id);
      if (final.endedAt && validCallToken(token)) {
        const admission = await this.admission(tx, final),
          hash = callTokenHash(token);
        const normal =
          Date.now() - final.endedAt.getTime() <= 15000 &&
          ["HOST_ENDED", "GUEST_ENDED"].includes(final.endReason ?? "") &&
          final.guestTokenHash === hash;
        const refused =
          Date.now() - final.endedAt.getTime() <= 120000 &&
          admission.decision === "REFUSED" &&
          admission.request_token_hash === hash;
        if (normal || refused) {
          await this.freshHost(tx, final);
          return this.present(tx, final, "GUEST");
        }
      }
      const { room } = await this.guest(tx, id, token);
      return this.present(tx, await this.active(tx, room), "GUEST");
    });
  }
  private async join(tx: Db, room: NativeCall, role: Role, connected: boolean) {
    room = await this.active(tx, room);
    if (room.endedAt) throw new BadRequestException("Chamada encerrada.");
    const now = new Date();
    room = await tx.nativeCall.update({
      where: { id: room.id },
      data:
        role === "HOST"
          ? { hostJoinedAt: room.hostJoinedAt ?? now, hostSeenAt: now }
          : { guestJoinedAt: room.guestJoinedAt ?? now, guestSeenAt: now },
    });
    if (connected && room.hostJoinedAt && room.guestJoinedAt && !room.startedAt) {
      room = await tx.nativeCall.update({
        where: { id: room.id },
        data: { status: "IN_PROGRESS", startedAt: now },
      });
      await this.log(tx, room, "INICIADA");
    }
    return room;
  }
  async hostJoin(id: string, current: AuthenticatedUser, connected: boolean) {
    return this.db.$transaction(async (tx) =>
      this.view(await this.join(tx, await this.host(tx, id, current), "HOST", connected), "HOST"),
    );
  }
  async guestJoin(id: string, token: string, connected: boolean) {
    return this.db.$transaction(async (tx) => {
      const initialGuest = await this.guest(tx, id, token, true);
      let room = initialGuest.room;
      const isSession = initialGuest.isSession;
      const admission = await this.admission(tx, room);
      if (admission.decision !== "APPROVED")
        throw new ForbiddenException("Aguarde a autorização do atendente.");
      const issued = isSession ? null : callToken();
      if (issued)
        room = await tx.nativeCall.update({
          where: { id },
          data: { guestTokenHash: callTokenHash(issued) },
        });
      return {
        ...(await this.present(tx, await this.join(tx, room, "GUEST", connected), "GUEST")),
        ...(issued ? { participantToken: issued } : {}),
      };
    });
  }
  private async poll(tx: Db, room: NativeCall, role: Role, after = "0") {
    room = await this.active(tx, room);
    if (!/^\d{1,4}$/.test(after) || Number(after) > 512)
      throw new BadRequestException("Cursor inválido.");
    const signals = room.endedAt
      ? []
      : await tx.nativeCallSignal.findMany({
          where: {
            tenantId: room.tenantId,
            callId: room.id,
            sender: role === "HOST" ? "GUEST" : "HOST",
            position: { gt: Number(after) },
          },
          orderBy: { position: "asc" },
          take: 50,
        });
    if (!room.endedAt)
      await tx.nativeCall.update({
        where: { id: room.id },
        data: role === "HOST" ? { hostSeenAt: new Date() } : { guestSeenAt: new Date() },
      });
    return {
      room: await this.present(tx, room, role),
      signals: signals.map((s) => ({ id: s.position.toString(), signal: s.payload })),
      cursor: signals.length ? signals[signals.length - 1].position.toString() : after,
    };
  }
  private async signal(tx: Db, room: NativeCall, role: Role, value: unknown) {
    room = await this.active(tx, room);
    if (room.endedAt || !room.hostJoinedAt || !room.guestJoinedAt)
      throw new BadRequestException("Aguarde os participantes entrarem.");
    const payload = callSignal(value);
    if (
      (payload.type === "offer" && role !== "HOST") ||
      (payload.type === "answer" && role !== "GUEST")
    )
      throw new ForbiddenException("Sinal de participante inválido.");
    const position =
      (await tx.nativeCallSignal.count({ where: { tenantId: room.tenantId, callId: room.id } })) +
      1;
    if (position > 512)
      throw new BadRequestException("Limite de sinalização atingido. Reinicie a chamada.");
    await tx.nativeCallSignal.create({
      data: {
        tenantId: room.tenantId,
        callId: room.id,
        position,
        sender: role,
        payload: payload as Prisma.InputJsonValue,
      },
    });
    return { accepted: true };
  }
  private async admittedGuest(tx: Db, id: string, token: string) {
    const { room } = await this.guest(tx, id, token, true);
    if (!room.guestJoinedAt || (await this.admission(tx, room)).decision !== "APPROVED")
      throw new ForbiddenException("Participação não autorizada.");
    return room;
  }
  async hostSignals(id: string, current: AuthenticatedUser, after?: string) {
    return this.db.$transaction(async (tx) =>
      this.poll(tx, await this.host(tx, id, current), "HOST", after),
    );
  }
  async guestSignals(id: string, token: string, after?: string) {
    return this.db.$transaction(async (tx) =>
      this.poll(tx, await this.admittedGuest(tx, id, token), "GUEST", after),
    );
  }
  async hostSignal(id: string, current: AuthenticatedUser, value: unknown) {
    return this.db.$transaction(async (tx) =>
      this.signal(tx, await this.host(tx, id, current), "HOST", value),
    );
  }
  async guestSignal(id: string, token: string, value: unknown) {
    return this.db.$transaction(async (tx) =>
      this.signal(tx, await this.admittedGuest(tx, id, token), "GUEST", value),
    );
  }
  async hostEnd(id: string, current: AuthenticatedUser) {
    return this.db.$transaction(async (tx) =>
      this.view(await this.finish(tx, await this.host(tx, id, current), "HOST_ENDED"), "HOST"),
    );
  }
  async guestEnd(id: string, token: string) {
    return this.db.$transaction(async (tx) =>
      this.view(
        await this.finish(tx, (await this.guest(tx, id, token, true)).room, "GUEST_ENDED"),
        "GUEST",
      ),
    );
  }
  /** Internal room authority for individually authenticated group participants. Never exposed as a controller. */
  async withRoomAuthority<T>(id: string, fn: (tx: Db, room: NativeCall) => Promise<T>): Promise<T> {
    return this.db.$transaction(async (tx) => {
      const room = await this.active(tx, await this.lock(tx, id));
      await this.freshHost(tx, room);
      return fn(tx, room);
    });
  }
  async withParticipant<T>(
    id: string,
    access: { current: AuthenticatedUser } | { token: string },
    fn: (tx: Db, room: NativeCall, role: Role) => Promise<T>,
    allowFinalChunk = false,
  ): Promise<T> {
    return this.db.$transaction(async (tx) => {
      const role: Role = "current" in access ? "HOST" : "GUEST";
      let room: NativeCall;
      if ("current" in access) room = await this.host(tx, id, access.current);
      else if (allowFinalChunk) {
        room = await this.lock(tx, id);
        if (
          !validCallToken(access.token) ||
          room.guestTokenHash !== callTokenHash(access.token) ||
          (room.endedAt &&
            (Date.now() - room.endedAt.getTime() > 15000 ||
              !["HOST_ENDED", "GUEST_ENDED"].includes(room.endReason ?? "")))
        )
          throw new NotFoundException("Chamada indisponível.");
        await this.freshHost(tx, room);
      } else room = (await this.guest(tx, id, access.token, true)).room;
      if (role === "GUEST" && !room.guestJoinedAt)
        throw new ForbiddenException("Aguarde a autorização e entre na chamada.");
      return fn(tx, room, role);
    });
  }
  private async sweep() {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      await this.db.nativeCall.updateMany({
        where: { endedAt: { lt: new Date(Date.now() - 15000) }, guestTokenHash: { not: null } },
        data: { guestTokenHash: null },
      });
      let cursor: string | undefined;
      for (let page = 0; page < 20; page++) {
        const rows = await this.db.nativeCall.findMany({
          where: { endedAt: null },
          orderBy: { id: "asc" },
          take: 100,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        });
        if (!rows.length) break;
        for (const row of rows) {
          cursor = row.id;
          try {
            await this.db.$transaction(async (tx) => {
              let room = await this.lock(tx, row.id);
              if (room.endedAt) return;
              room = await this.delivery(tx, room);
              try {
                await this.freshHost(tx, room);
              } catch {
                return this.finish(tx, room, "ACCESS_REVOKED");
              }
              const checked = await this.active(tx, room);
              if (checked.endedAt) return;
              const now = Date.now();
              if (
                checked.startedAt &&
                ((checked.hostSeenAt && now - checked.hostSeenAt.getTime() > 120000) ||
                  (checked.guestSeenAt && now - checked.guestSeenAt.getTime() > 120000))
              )
                await this.finish(tx, checked, "DISCONNECTED");
            });
          } catch {
            /* One unavailable room must not block the remaining rooms. */
          }
        }
        if (rows.length < 100) break;
      }
    } finally {
      this.sweeping = false;
    }
  }
}
