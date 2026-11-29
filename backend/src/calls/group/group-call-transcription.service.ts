import {
  BadRequestException,
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import type { AuthenticatedUser } from "../../auth/auth.types";
import { GroupCallService } from "./group-call.service";
import { CallTranscriptionService, type AudioChunk } from "../call-transcription.service";
type Access = { current: AuthenticatedUser } | { token: string };
@Injectable()
export class GroupCallTranscriptionService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(GroupCallService) private readonly groups: GroupCallService,
    @Inject(CallTranscriptionService) private readonly processor: CallTranscriptionService,
  ) {}
  onModuleInit() {
    this.timer = setInterval(() => void this.retention().catch(() => {}), 300000);
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }
  private async allowed(tenant: string, id: string, revision: number) {
    const rows = await this.db.$queryRaw<
      Array<{ allowed: boolean }>
    >`SELECT g.transcription_requested AND g.revision=${revision} AND cfg.enabled AND (n."endedAt" IS NULL OR(n."endReason"='HOST_ENDED' AND n."endedAt">CURRENT_TIMESTAMP-INTERVAL '15 seconds')) AND n."expiresAt">CURRENT_TIMESTAMP AND NOT EXISTS(SELECT 1 FROM trixus_chat_workspace.group_call_participants p WHERE p.tenant_id=g.tenant_id AND p.call_id=g.call_id AND ((p.status='APPROVED' AND NOT p.consent) OR(p.status='LEFT' AND p.removed_at IS NULL))) AS allowed FROM trixus_chat_workspace.group_call_rooms g JOIN public.native_calls n ON n.id=g.call_id AND n."tenantId"=g.tenant_id JOIN trixus_chat_workspace.call_transcription_settings cfg ON cfg.tenant_id=g.tenant_id WHERE g.tenant_id=${tenant} AND g.call_id=${id}`;
    return !!rows[0]?.allowed;
  }
  async status(id: string, access: Access) {
    return this.groups.withParticipant(id, access, async (tx, room, p) => {
      await tx.$executeRaw`UPDATE trixus_chat_workspace.group_call_transcripts SET status='FAILED',error='Processamento interrompido.',updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${room.tenantId} AND call_id=${id} AND status='PROCESSING' AND updated_at<CURRENT_TIMESTAMP-INTERVAL '3 minutes'`;
      const settings = await this.processor.groupSettings(tx, room.tenantId),
        rows = await tx.$queryRaw<
          Array<{ revision: number; transcription_requested: boolean; authorized: boolean }>
        >`SELECT g.revision,g.transcription_requested,NOT EXISTS(SELECT 1 FROM trixus_chat_workspace.group_call_participants other WHERE other.tenant_id=g.tenant_id AND other.call_id=g.call_id AND ((other.status='APPROVED' AND NOT other.consent) OR(other.status='LEFT' AND other.removed_at IS NULL))) AS authorized FROM trixus_chat_workspace.group_call_rooms g WHERE g.tenant_id=${room.tenantId} AND g.call_id=${id}`;
      const state = rows[0];
      const sequence = await tx.$queryRaw<
        Array<{ sequence: number }>
      >`SELECT COALESCE(MAX(sequence),0)::INTEGER AS sequence FROM trixus_chat_workspace.group_call_transcripts WHERE tenant_id=${room.tenantId} AND call_id=${id} AND participant_id=${p.id}`;
      const chunks =
        p.role === "HOST"
          ? await tx.$queryRaw<
              Array<{
                speaker: string;
                speakerName: string;
                sequence: number;
                start_ms: number;
                end_ms: number;
                status: string;
                content: string | null;
                error: string | null;
              }>
            >`SELECT c.participant_id AS speaker,p.name AS "speakerName",c.sequence,c.start_ms,c.end_ms,c.status,c.content,c.error FROM trixus_chat_workspace.group_call_transcripts c JOIN trixus_chat_workspace.group_call_participants p ON p.tenant_id=c.tenant_id AND p.call_id=c.call_id AND p.id=c.participant_id WHERE c.tenant_id=${room.tenantId} AND c.call_id=${id} ORDER BY c.start_ms,c.participant_id,c.sequence LIMIT 5760`
          : [];
      return {
        endedAt: room.endedAt,
        endReason: room.endReason,
        enabled: settings.enabled,
        provider:
          settings.provider === "OPENAI" ? "OpenAI (serviço externo)" : "Transcrição local TRIXUS",
        requested: state.transcription_requested,
        consented: p.consent,
        active:
          settings.enabled &&
          state.transcription_requested &&
          state.authorized &&
          !!room.startedAt &&
          !room.endedAt,
        revision: state.revision,
        nextSequence: (sequence[0]?.sequence ?? 0) + 1,
        chunks,
      };
    });
  }
  async request(id: string, current: AuthenticatedUser, enabled: boolean) {
    await this.groups.withParticipant(id, { current }, async (tx, room, p) => {
      if (p.role !== "HOST")
        throw new BadRequestException("Somente o responsável solicita a transcrição.");
      const settings = await this.processor.groupSettings(tx, room.tenantId);
      if (!settings.enabled)
        throw new ServiceUnavailableException("Transcrição desabilitada nesta empresa.");
      await tx.$executeRaw`UPDATE trixus_chat_workspace.group_call_rooms SET transcription_requested=${enabled},revision=revision+1 WHERE tenant_id=${room.tenantId} AND call_id=${id}`;
      await tx.$executeRaw`UPDATE trixus_chat_workspace.group_call_participants SET consent=CASE WHEN id=${p.id} THEN ${enabled} ELSE false END WHERE tenant_id=${room.tenantId} AND call_id=${id}`;
      await this.groups.recordTranscriptEvent(
        tx,
        room,
        `"${p.name}" ${enabled ? "solicitou e autorizou" : "interrompeu"} a transcrição.`,
      );
    });
    return this.status(id, { current });
  }
  async consent(id: string, access: Access, accepted: boolean) {
    await this.groups.withParticipant(id, access, async (tx, room, p) => {
      const settings = await this.processor.groupSettings(tx, room.tenantId),
        rows = await tx.$queryRaw<
          Array<{ transcription_requested: boolean }>
        >`SELECT transcription_requested FROM trixus_chat_workspace.group_call_rooms WHERE tenant_id=${room.tenantId} AND call_id=${id}`;
      if (!settings.enabled || !rows[0]?.transcription_requested)
        throw new BadRequestException("Transcrição não solicitada.");
      await tx.$executeRaw`UPDATE trixus_chat_workspace.group_call_participants SET consent=${accepted} WHERE tenant_id=${room.tenantId} AND call_id=${id} AND id=${p.id}`;
      await tx.$executeRaw`UPDATE trixus_chat_workspace.group_call_rooms SET revision=revision+1 WHERE tenant_id=${room.tenantId} AND call_id=${id}`;
      await this.groups.recordTranscriptEvent(
        tx,
        room,
        `"${p.name}" ${accepted ? "autorizou" : "retirou a autorização de"} transcrição.`,
      );
    });
    return this.status(id, access);
  }
  async chunk(id: string, access: Access, input: AudioChunk) {
    if (
      input.sequence < 1 ||
      input.sequence > 720 ||
      input.endMs <= input.startMs ||
      input.endMs - input.startMs > 15000 ||
      !["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"].includes(
        input.mimeType,
      ) ||
      input.data.length > 700000 ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(input.data)
    )
      throw new BadRequestException("Bloco de áudio inválido.");
    const body = Buffer.from(input.data, "base64");
    if (!body.length || body.length > 512 * 1024 || body.toString("base64") !== input.data) {
      body.fill(0);
      throw new BadRequestException("Bloco de áudio inválido.");
    }
    try {
      const job = await this.groups.withParticipant(
        id,
        access,
        async (tx, room, p) => {
          if (
            !p.joined_at ||
            !room.startedAt ||
            input.startMs < 0 ||
            input.endMs >
              Math.max(0, (room.endedAt?.getTime() ?? Date.now()) - room.startedAt.getTime()) + 1000
          )
            throw new BadRequestException("Bloco fora do período da chamada.");
          const settings = await this.processor.groupSettings(tx, room.tenantId),
            rows = await tx.$queryRaw<
              Array<{ revision: number; transcription_requested: boolean; authorized: boolean }>
            >`SELECT g.revision,g.transcription_requested,NOT EXISTS(SELECT 1 FROM trixus_chat_workspace.group_call_participants other WHERE other.tenant_id=g.tenant_id AND other.call_id=g.call_id AND ((other.status='APPROVED' AND NOT other.consent) OR(other.status='LEFT' AND other.removed_at IS NULL))) AS authorized FROM trixus_chat_workspace.group_call_rooms g WHERE g.tenant_id=${room.tenantId} AND g.call_id=${id}`;
          const state = rows[0];
          if (!settings.enabled || !state.transcription_requested || !state.authorized)
            throw new BadRequestException("Todos os participantes devem autorizar a transcrição.");
          const inserted = await tx.$queryRaw<
            Array<{ sequence: number }>
          >`INSERT INTO trixus_chat_workspace.group_call_transcripts(tenant_id,call_id,participant_id,sequence,start_ms,end_ms,revision,status,provider,model) VALUES(${room.tenantId},${id},${p.id},${input.sequence},${input.startMs},${input.endMs},${state.revision},'PROCESSING',${settings.provider},${settings.model ?? "whisper-tiny"}) ON CONFLICT DO NOTHING RETURNING sequence`;
          return inserted.length
            ? { tenant: room.tenantId, participant: p.id, revision: state.revision, settings }
            : null;
        },
        true,
      );
      if (!job) {
        body.fill(0);
        return { accepted: true };
      }
      const fail = async () => {
        await this.db
          .$executeRaw`UPDATE trixus_chat_workspace.group_call_transcripts SET status='FAILED',error='Transcrição indisponível. A chamada foi preservada.',updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${job.tenant} AND call_id=${id} AND participant_id=${job.participant} AND sequence=${input.sequence} AND status='PROCESSING'`;
      };
      try {
        this.processor.enqueueGroupAudio(
          job.settings,
          job.tenant,
          body,
          input.mimeType,
          () => this.allowed(job.tenant, id, job.revision),
          async (text, model) => {
            // Recheck consent and configuration in the same SQL statement that persists the result.
            const changed = await this.db
              .$executeRaw`UPDATE trixus_chat_workspace.group_call_transcripts c SET status='READY',content=${text},model=${model},error=NULL,updated_at=CURRENT_TIMESTAMP FROM trixus_chat_workspace.group_call_rooms g JOIN public.native_calls n ON n.id=g.call_id AND n."tenantId"=g.tenant_id JOIN trixus_chat_workspace.call_transcription_settings cfg ON cfg.tenant_id=g.tenant_id WHERE c.tenant_id=${job.tenant} AND c.call_id=${id} AND c.participant_id=${job.participant} AND c.sequence=${input.sequence} AND c.status='PROCESSING' AND g.tenant_id=c.tenant_id AND g.call_id=c.call_id AND g.revision=${job.revision} AND g.transcription_requested AND cfg.enabled AND (n."endedAt" IS NULL OR(n."endReason"='HOST_ENDED' AND n."endedAt">CURRENT_TIMESTAMP-INTERVAL '15 seconds')) AND NOT EXISTS(SELECT 1 FROM trixus_chat_workspace.group_call_participants p WHERE p.tenant_id=g.tenant_id AND p.call_id=g.call_id AND ((p.status='APPROVED' AND NOT p.consent) OR(p.status='LEFT' AND p.removed_at IS NULL)))`;
            if (!changed) await fail();
          },
          fail,
        );
      } catch (error) {
        await fail();
        throw error;
      }
      return { accepted: true };
    } catch (error) {
      body.fill(0);
      throw error;
    }
  }
  private async retention() {
    await this.db
      .$executeRaw`UPDATE trixus_chat_workspace.group_call_transcripts c SET content=NULL,error=NULL,status='EXPIRED',updated_at=CURRENT_TIMESTAMP FROM public.native_calls n LEFT JOIN trixus_chat_workspace.call_transcription_settings cfg ON cfg.tenant_id=n."tenantId" WHERE c.tenant_id=n."tenantId" AND c.call_id=n.id AND n."endedAt" IS NOT NULL AND n."endedAt"<CURRENT_TIMESTAMP-(COALESCE(cfg.retention_days,30)*INTERVAL '1 day') AND(c.content IS NOT NULL OR c.error IS NOT NULL)`;
  }
}
