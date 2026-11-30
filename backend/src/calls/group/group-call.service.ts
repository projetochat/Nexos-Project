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
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { randomUUID } from "node:crypto";
import type { AuthenticatedUser } from "../../auth/auth.types";
import { NativeCall, Prisma } from "../../generated/prisma";
import { PrismaService } from "../../prisma/prisma.service";
import { MessagesService } from "../../conversations/messages.service";
import { NativeCallService } from "../native-call.service";
import {
  callTokenHash,
  validCallToken,
  validInvitationToken,
  safeCallLogo,
} from "../native-call-policy";
import {
  GROUP_CALL_MAX_PARTICIPANTS,
  participantGrant,
  sfuJwt,
  validateSfuParticipantToken,
  sfuPublicEndpoint,
  sfuRoomName,
} from "./sfu-policy";
import { OwnSfuAdmin } from "./sfu-admin";
type Db = Prisma.TransactionClient;
type Participant = {
  id: string;
  name: string;
  role: "HOST" | "GUEST";
  status: "REQUESTED" | "APPROVED" | "REFUSED" | "LEFT";
  revision: number;
  consent: boolean;
  joined_at: Date | null;
  seen_at: Date | null;
};
type Access = { current: AuthenticatedUser } | { token: string };
@Injectable()
export class GroupCallService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private sweeping = false;
  private sweepCursor = "";
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(NativeCallService) private readonly calls: NativeCallService,
    @Inject(MessagesService) private readonly messages: MessagesService,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}
  onModuleInit() {
    if (this.config.get("TRIXUS_CALLS_SFU_ENABLED") === "true")
      this.timer = setInterval(() => void this.sweep().catch(() => {}), 5000);
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }
  private settings() {
    if (this.config.get("TRIXUS_CALLS_SFU_ENABLED") !== "true")
      throw new ServiceUnavailableException(
        "Chamadas em grupo ainda não estão habilitadas neste ambiente.",
      );
    const key = this.config.get<string>("TRIXUS_CALLS_SFU_KEY") ?? "",
      secret = this.config.get<string>("TRIXUS_CALLS_SFU_SECRET") ?? "";
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(key) || secret.length < 32)
      throw new ServiceUnavailableException(
        "A infraestrutura própria de chamadas ainda não está configurada.",
      );
    if ((this.config.get<string>("TRIXUS_CALLS_MEDIA_GATEWAY_SECRET") ?? "").length < 32)
      throw new ServiceUnavailableException(
        "O controle de acesso da mídia ainda não está configurado.",
      );
    const endpoint = sfuPublicEndpoint(
      this.config.get<string>("TRIXUS_CALLS_SFU_PUBLIC_URL") ?? "",
      this.config.get<string>("TRIXUS_CALLS_PUBLIC_URL") ?? "",
    );
    const admin = new OwnSfuAdmin(
      this.config.get<string>("TRIXUS_CALLS_SFU_INTERNAL_URL") ?? "",
      key,
      secret,
    );
    return { key, secret, endpoint, admin };
  }
  capabilities() {
    try {
      this.settings();
      return { groupEnabled: true, maxParticipants: GROUP_CALL_MAX_PARTICIPANTS };
    } catch {
      return { groupEnabled: false, maxParticipants: 2 };
    }
  }
  private async group(tx: Db, room: NativeCall) {
    const rows = await tx.$queryRaw<
      Array<{ room_name: string; revision: number; transcription_requested: boolean }>
    >`SELECT room_name,revision,transcription_requested FROM trixus_chat_workspace.group_call_rooms WHERE tenant_id=${room.tenantId} AND call_id=${room.id}`;
    if (!rows[0]) throw new NotFoundException("Esta chamada não é uma sala em grupo.");
    return rows[0];
  }
  private async participants(tx: Db, room: NativeCall) {
    return tx.$queryRaw<
      Participant[]
    >`SELECT id,name,role,status,revision,consent,joined_at,seen_at FROM trixus_chat_workspace.group_call_participants WHERE tenant_id=${room.tenantId} AND call_id=${room.id} ORDER BY requested_at,id`;
  }
  private async authority(tx: Db, room: NativeCall, access: Access, allowInvite = false) {
    await this.group(tx, room);
    const rows = await this.participants(tx, room);
    if ("current" in access) {
      if (
        access.current.tenantId !== room.tenantId ||
        access.current.membershipId !== room.hostMembershipId ||
        access.current.sid !== room.hostSessionId
      )
        throw new NotFoundException("Chamada indisponível.");
      return rows.find((p) => p.role === "HOST")!;
    }
    if (!validInvitationToken(access.token)) throw new NotFoundException("Convite inválido.");
    const found = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM trixus_chat_workspace.group_call_participants WHERE tenant_id=${room.tenantId} AND call_id=${room.id} AND token_hash=${callTokenHash(access.token)}`;
    if (found[0]) return rows.find((p) => p.id === found[0].id)!;
    if (
      allowInvite &&
      !room.endedAt &&
      room.inviteExpiresAt > new Date() &&
      (room.inviteTokenHash === callTokenHash(access.token) ||
        (await this.calls.isProtocolInvitation(tx, room, access.token)))
    )
      return null;
    throw new NotFoundException("Convite inválido ou expirado.");
  }
  private async event(tx: Db, room: NativeCall, text: string) {
    await this.messages.createSystemMessage(
      tx,
      room.conversationId,
      { tenantId: room.tenantId, membershipId: room.hostMembershipId } as AuthenticatedUser,
      "CHAMADA EM GRUPO — " + text,
      new Date(),
      { updateConversation: false },
    );
  }
  recordTranscriptEvent(tx: Db, room: NativeCall, text: string) {
    return this.event(tx, room, text);
  }
  private async revision(tx: Db, room: NativeCall) {
    await tx.$executeRaw`UPDATE trixus_chat_workspace.group_call_rooms SET revision=revision+1 WHERE tenant_id=${room.tenantId} AND call_id=${room.id}`;
  }
  private async projection(tx: Db, room: NativeCall, p: Participant | null) {
    const group = await this.group(tx, room),
      all = await this.participants(tx, room),
      host = p?.role === "HOST",
      approved = p?.status === "APPROVED";
    const snapshot = await tx.$queryRaw<
      Array<{ instance_name: string; logo_url: string | null; protocol: string | null }>
    >`SELECT instance_name,logo_url,protocol FROM trixus_chat_workspace.call_admissions WHERE tenant_id=${room.tenantId} AND call_id=${room.id}`;
    return {
      id: room.id,
      transport: "SFU",
      mode: room.mode,
      hostName: room.hostName,
      guestName: room.guestName,
      hostJoinedAt: room.hostJoinedAt,
      startedAt: room.startedAt,
      endedAt: room.endedAt,
      expiresAt: room.expiresAt,
      inviteExpiresAt: room.inviteExpiresAt,
      recording: false,
      maxParticipants: GROUP_CALL_MAX_PARTICIPANTS,
      participantId: p?.id ?? null,
      admission: p?.status ?? "INVITED",
      admissionRevision: p?.revision ?? 0,
      revision: group.revision,
      instanceName: snapshot[0]?.instance_name,
      protocol: snapshot[0]?.protocol,
      logoUrl: safeCallLogo(
        snapshot[0]?.logo_url,
        this.config.get<string>("TRIXUS_CALLS_PUBLIC_URL") ?? "",
      ),
      participants: (host ? all : approved ? all.filter((x) => x.status === "APPROVED") : []).map(
        (x) => ({
          id: x.id,
          name: x.name,
          role: x.role,
          status: x.status,
          revision: x.revision,
          joined: !!x.joined_at,
        }),
      ),
      transcriptionRequested: group.transcription_requested,
    };
  }
  async create(
    conversationId: string,
    mode: "AUDIO" | "VIDEO",
    current: AuthenticatedUser,
    requestToken: string,
    sendInvite = true,
  ) {
    const cfg = this.settings();
    const created = await this.calls.create(conversationId, mode, current, requestToken, "SFU");
    await this.calls.withRoomAuthority(created.id, async (tx, room) => {
      if (room.endedAt) throw new BadRequestException("Chamada encerrada.");
      const settings = await tx.$queryRaw<
        Array<{ enabled: boolean; automatic: boolean }>
      >`SELECT enabled,automatic FROM trixus_chat_workspace.call_transcription_settings WHERE tenant_id=${room.tenantId}`;
      await tx.$executeRaw`INSERT INTO trixus_chat_workspace.group_call_rooms(tenant_id,call_id,room_name,transcription_requested) VALUES(${room.tenantId},${room.id},${sfuRoomName(room.tenantId, room.id)},${!!settings[0]?.enabled && !!settings[0]?.automatic}) ON CONFLICT DO NOTHING`;
      if (!(await this.participants(tx, room)).some((p) => p.role === "HOST"))
        await tx.$executeRaw`INSERT INTO trixus_chat_workspace.group_call_participants(tenant_id,call_id,id,name,role,status,decided_at) VALUES(${room.tenantId},${room.id},${randomUUID()},${room.hostName},'HOST','APPROVED',CURRENT_TIMESTAMP)`;
    });
    if (!sendInvite)
      return {
        ...created,
        transport: "SFU",
        maxParticipants: GROUP_CALL_MAX_PARTICIPANTS,
        inviteStatus: "PREPARED",
      };
    try {
      await cfg.admin.ensure(sfuRoomName(current.tenantId, created.id));
      const sent = await this.calls.invite(created.id, created.inviteToken, current);
      return {
        ...created,
        transport: "SFU",
        maxParticipants: GROUP_CALL_MAX_PARTICIPANTS,
        inviteStatus: sent.status,
      };
    } catch {
      return {
        ...created,
        transport: "SFU",
        maxParticipants: GROUP_CALL_MAX_PARTICIPANTS,
        inviteStatus: "UNCONFIRMED",
        inviteError:
          "Não foi possível confirmar o envio do convite. A sala foi preservada para nova tentativa ou encerramento.",
      };
    }
  }
  async state(id: string, access: Access) {
    return this.calls.withRoomAuthority(id, async (tx, room) => {
      if (room.endedAt && Date.now() - room.endedAt.getTime() > 120000)
        throw new NotFoundException("Chamada encerrada.");
      const p = await this.authority(tx, room, access, true);
      if (p?.role === "HOST" && !room.endedAt)
        await tx.nativeCall.update({ where: { id }, data: { hostSeenAt: new Date() } });
      if (p?.status === "APPROVED" && !room.endedAt)
        await tx.$executeRaw`UPDATE trixus_chat_workspace.group_call_participants SET seen_at=CURRENT_TIMESTAMP WHERE tenant_id=${room.tenantId} AND call_id=${id} AND id=${p.id}`;
      return this.projection(tx, room, p);
    });
  }
  async request(id: string, invite: string, requestToken: string, name: string) {
    if (!validCallToken(requestToken) || !name.trim() || name.trim().length > 80)
      throw new BadRequestException("Informe seu nome para solicitar entrada.");
    return this.calls.withRoomAuthority(id, async (tx, room) => {
      if (room.endedAt || room.expiresAt <= new Date())
        throw new BadRequestException("Chamada encerrada.");
      const existing = await this.authority(tx, room, { token: requestToken }, false).catch(
        (error) => {
          if (error instanceof NotFoundException) return null;
          throw error;
        },
      );
      if (existing)
        return { ...(await this.projection(tx, room, existing)), participantToken: requestToken };
      const claimant = await this.authority(tx, room, { token: invite }, true);
      if (claimant || room.inviteExpiresAt <= new Date())
        throw new ForbiddenException("Use um convite válido para solicitar participação.");
      const participants = await this.participants(tx, room);
      if (
        participants.length >= 64 ||
        participants.filter((p) => p.status === "REQUESTED").length >= 16
      )
        throw new ConflictException("A sala já possui solicitações aguardando aprovação.");
      const participant = {
        id: randomUUID(),
        name: name.trim(),
        role: "GUEST",
        status: "REQUESTED",
        revision: 1,
        consent: false,
        joined_at: null,
        seen_at: null,
      } as Participant;
      await tx.$executeRaw`INSERT INTO trixus_chat_workspace.group_call_participants(tenant_id,call_id,id,name,role,status,token_hash) VALUES(${room.tenantId},${id},${participant.id},${participant.name},'GUEST','REQUESTED',${callTokenHash(requestToken)})`;
      await this.revision(tx, room);
      await this.event(tx, room, `"${participant.name}" solicitou participação.`);
      return { ...(await this.projection(tx, room, participant)), participantToken: requestToken };
    });
  }
  async decide(
    id: string,
    current: AuthenticatedUser,
    participantId: string,
    revision: number,
    accepted: boolean,
  ) {
    return this.calls.withRoomAuthority(id, async (tx, room) => {
      await this.authority(tx, room, { current });
      if (room.endedAt) throw new BadRequestException("Chamada encerrada.");
      const all = await this.participants(tx, room),
        p = all.find((p) => p.id === participantId);
      if (!p || p.role !== "GUEST" || p.status !== "REQUESTED" || p.revision !== revision)
        throw new ConflictException("A solicitação mudou.");
      if (
        accepted &&
        all.filter((p) => p.status === "APPROVED").length >= GROUP_CALL_MAX_PARTICIPANTS
      )
        throw new ConflictException("A sala permite até 10 pessoas, incluindo o responsável.");
      await tx.$executeRaw`UPDATE trixus_chat_workspace.group_call_participants SET status=${accepted ? "APPROVED" : "REFUSED"},revision=revision+1,decided_at=CURRENT_TIMESTAMP,consent=false WHERE tenant_id=${room.tenantId} AND call_id=${id} AND id=${participantId}`;
      await this.revision(tx, room);
      await this.event(
        tx,
        room,
        `Participação de "${p.name}" ${accepted ? "autorizada" : "recusada"}.`,
      );
      return this.projection(tx, room, all.find((x) => x.role === "HOST")!);
    });
  }
  async withParticipant<T>(
    id: string,
    access: Access,
    fn: (tx: Db, room: NativeCall, p: Participant) => Promise<T>,
    allowFinal = false,
  ) {
    return this.calls.withRoomAuthority(id, async (tx, room) => {
      const p = await this.authority(tx, room, access);
      if (
        !p ||
        p.status !== "APPROVED" ||
        (room.endedAt &&
          !(
            allowFinal &&
            room.endReason === "HOST_ENDED" &&
            Date.now() - room.endedAt.getTime() <= 15000
          ))
      )
        throw new ForbiddenException("Aguarde a aprovação para participar.");
      return fn(tx, room, p);
    });
  }
  async join(id: string, access: Access) {
    const cfg = this.settings();
    const target = await this.withParticipant(id, access, async (tx, room) => ({
      name: (await this.group(tx, room)).room_name,
    }));
    await cfg.admin.ensure(target.name);
    return this.withParticipant(id, access, async (tx, room, p) => {
      const all = await this.participants(tx, room);
      if (!all.some((p) => p.role === "HOST" && p.joined_at) && p.role !== "HOST")
        throw new ConflictException("Aguarde o responsável entrar na sala.");
      await tx.$executeRaw`UPDATE trixus_chat_workspace.group_call_participants SET joined_at=COALESCE(joined_at,CURRENT_TIMESTAMP),seen_at=CURRENT_TIMESTAMP WHERE tenant_id=${room.tenantId} AND call_id=${id} AND id=${p.id}`;
      if (p.role === "HOST")
        await tx.nativeCall.update({
          where: { id },
          data: { hostJoinedAt: room.hostJoinedAt ?? new Date(), hostSeenAt: new Date() },
        });
      if (!room.startedAt && all.some((x) => x.joined_at && x.id !== p.id)) {
        room = await tx.nativeCall.update({
          where: { id },
          data: { status: "IN_PROGRESS", startedAt: new Date() },
        });
        await this.event(tx, room, "Comunicação iniciada.");
      }
      return {
        ...(await this.projection(tx, room, p)),
        endpoint: cfg.endpoint.replace(/\/$/, "") + "/" + id,
        mediaToken: sfuJwt(cfg.key, cfg.secret, p.id, participantGrant(target.name), p.name),
      };
    });
  }
  async mediaAuthority(id: string, token: string, established: boolean) {
    const cfg = this.settings(),
      identity = validateSfuParticipantToken(token, cfg.key, cfg.secret, established);
    return this.calls.withRoomAuthority(id, async (tx, room) => {
      const group = await this.group(tx, room);
      if (room.endedAt || identity.room !== group.room_name)
        throw new ForbiddenException("Chamada encerrada.");
      const p = (await this.participants(tx, room)).find((p) => p.id === identity.identity);
      if (!p || p.status !== "APPROVED" || !p.joined_at)
        throw new ForbiddenException("Participação encerrada.");
      return {
        allowed: true,
        identity: p.id,
        room: group.room_name,
        expiresAt: room.expiresAt.toISOString(),
      };
    });
  }
  async leave(id: string, access: Access) {
    const removed = await this.calls.withRoomAuthority(id, async (tx, room) => {
      const p = await this.authority(tx, room, access);
      if (!p) throw new ForbiddenException();
      if (p.role === "HOST") throw new BadRequestException("O responsável deve encerrar a sala.");
      if (p.status === "LEFT") return { room: (await this.group(tx, room)).room_name, id: p.id };
      await tx.$executeRaw`UPDATE trixus_chat_workspace.group_call_participants SET status='LEFT',left_at=CURRENT_TIMESTAMP,consent=false,revision=revision+1 WHERE tenant_id=${room.tenantId} AND call_id=${id} AND id=${p.id}`;
      await this.revision(tx, room);
      await this.event(tx, room, `"${p.name}" saiu da sala.`);
      return { room: (await this.group(tx, room)).room_name, id: p.id };
    });
    try {
      await this.settings().admin.remove(removed.room, removed.id);
      await this.db
        .$executeRaw`UPDATE trixus_chat_workspace.group_call_participants SET removed_at=CURRENT_TIMESTAMP WHERE call_id=${id} AND id=${removed.id} AND status='LEFT'`;
    } catch {
      return { left: true, revocationPending: true };
    }
    return { left: true, revocationPending: false };
  }
  async end(id: string, current: AuthenticatedUser) {
    const room = await this.calls.withRoomAuthority(id, async (tx, n) => {
      await this.authority(tx, n, { current });
      return (await this.group(tx, n)).room_name;
    });
    await this.calls.hostEnd(id, current);
    await this.settings().admin.end(room);
    await this.db
      .$executeRaw`UPDATE trixus_chat_workspace.group_call_rooms SET closed_at=CURRENT_TIMESTAMP WHERE call_id=${id}`;
    return { ended: true };
  }
  private async sweep() {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const rows = await this.db.$queryRaw<
        Array<{ tenant_id: string; call_id: string; room_name: string; endedAt: Date | null }>
      >`SELECT g.tenant_id,g.call_id,g.room_name,n."endedAt" FROM trixus_chat_workspace.group_call_rooms g JOIN public.native_calls n ON n.id=g.call_id AND n."tenantId"=g.tenant_id WHERE g.closed_at IS NULL AND g.call_id>${this.sweepCursor} ORDER BY g.call_id LIMIT 100`;
      if (!rows.length) {
        this.sweepCursor = "";
        return;
      }
      for (const row of rows) {
        this.sweepCursor = row.call_id;
        if (row.endedAt) {
          try {
            await this.settings().admin.end(row.room_name);
            await this.db
              .$executeRaw`UPDATE trixus_chat_workspace.group_call_rooms SET closed_at=CURRENT_TIMESTAMP WHERE tenant_id=${row.tenant_id} AND call_id=${row.call_id}`;
          } catch {
            /* Preserve the existing fallback when this operation fails. */
          }
          continue;
        }
        // NativeCallService owns verified revocation/expiry. A transient DB failure is not a revocation.
        try {
          await this.calls.withRoomAuthority(row.call_id, async (tx, room) => {
            const stale = await tx.$queryRaw<
              Array<{ id: string; name: string }>
            >`UPDATE trixus_chat_workspace.group_call_participants SET status='LEFT',left_at=CURRENT_TIMESTAMP,consent=false,revision=revision+1 WHERE tenant_id=${room.tenantId} AND call_id=${room.id} AND role='GUEST' AND status='APPROVED' AND joined_at IS NOT NULL AND seen_at<CURRENT_TIMESTAMP-INTERVAL '120 seconds' RETURNING id,name`;
            if (stale.length) {
              await this.revision(tx, room);
              for (const p of stale) await this.event(tx, room, `"${p.name}" desconectou da sala.`);
            }
          });
        } catch {
          /* Preserve the existing fallback when this operation fails. */
        }
        const pending = await this.db.$queryRaw<
          Array<{ id: string }>
        >`SELECT id FROM trixus_chat_workspace.group_call_participants WHERE tenant_id=${row.tenant_id} AND call_id=${row.call_id} AND status='LEFT' AND removed_at IS NULL`;
        for (const p of pending) {
          try {
            await this.settings().admin.remove(row.room_name, p.id);
            await this.db
              .$executeRaw`UPDATE trixus_chat_workspace.group_call_participants SET removed_at=CURRENT_TIMESTAMP WHERE tenant_id=${row.tenant_id} AND call_id=${row.call_id} AND id=${p.id} AND status='LEFT'`;
          } catch {
            /* Preserve the existing fallback when this operation fails. */
          }
        }
      }
      if (rows.length < 100) this.sweepCursor = "";
    } finally {
      this.sweeping = false;
    }
  }
}
