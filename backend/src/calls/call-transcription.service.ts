import {
  OpenAiCallTranscriptionProvider,
  CALL_TRANSCRIPTION_MODELS,
} from "./openai-call-transcription-provider";
import { AiCredentialEncryptionService } from "../ai/ai-credential-encryption.service";
import {
  BadRequestException,
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma, NativeCall } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import { MessagesService } from "../conversations/messages.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import { NativeCallService } from "./native-call.service";
import { CallTranscriptionProviders } from "./call-transcription-provider";
import {
  localTranscriberUrl,
  transcribeLocalAudio,
} from "../conversations/local-transcriber-client";
type Access = { current: AuthenticatedUser } | { token: string };
export type CallTranscriptionSettings = {
  enabled: boolean;
  provider: string;
  language: "pt" | "en" | "es" | "auto";
  automatic: boolean;
  retention_days: number;
  connection_id: string | null;
  model: string | null;
};
type Settings = CallTranscriptionSettings;
type State = {
  requested: boolean;
  host_consent: boolean;
  guest_consent: boolean;
  revision: number;
};
export type AudioChunk = {
  sequence: number;
  startMs: number;
  endMs: number;
  mimeType: string;
  data: string;
};
@Injectable()
export class CallTranscriptionService implements OnModuleInit, OnModuleDestroy {
  private readonly providers = new CallTranscriptionProviders();
  private readonly queue: Array<{ run: () => Promise<void>; dispose: () => void }> = [];
  private slots = 0;
  private working = false;
  private timer?: ReturnType<typeof setInterval>;
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(NativeCallService) private readonly calls: NativeCallService,
    @Inject(MessagesService) private readonly messages: MessagesService,
    @Inject(AiCredentialEncryptionService) credentials: AiCredentialEncryptionService,
  ) {
    this.providers.register(new OpenAiCallTranscriptionProvider(db, credentials));
    this.providers.register({
      id: "NATIVE",
      transcribe: async (input) => ({
        text: await transcribeLocalAudio(input.body, input.mimeType, input.language, 15),
        model: "whisper-tiny",
      }),
    });
  }
  onModuleInit() {
    this.timer = setInterval(() => void this.retention().catch(() => {}), 300000);
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    for (const job of this.queue) job.dispose();
    this.queue.length = 0;
  }
  private async settingsFor(tx: Prisma.TransactionClient, tenant: string): Promise<Settings> {
    const rows = await tx.$queryRaw<
      Settings[]
    >`SELECT enabled,provider,language,automatic,retention_days,connection_id,model FROM trixus_chat_workspace.call_transcription_settings WHERE tenant_id=${tenant}`;
    return (
      rows[0] ?? {
        enabled: false,
        provider: "NATIVE",
        language: "pt",
        automatic: false,
        retention_days: 30,
        connection_id: null,
        model: null,
      }
    );
  }
  /** Shared bounded processing queue; callers must supply their own scoped authorization and persistence. */
  groupSettings(tx: Prisma.TransactionClient, tenant: string) {
    return this.settingsFor(tx, tenant);
  }
  enqueueGroupAudio(
    settings: Settings,
    tenantId: string,
    body: Buffer,
    mimeType: string,
    authorize: () => Promise<boolean>,
    complete: (text: string, model: string) => Promise<void>,
    failed: () => Promise<void>,
  ) {
    if (this.slots >= 4) {
      body.fill(0);
      throw new ServiceUnavailableException("Transcrição ocupada. A chamada continua normalmente.");
    }
    this.slots++;
    this.queue.push({
      dispose: () => {
        body.fill(0);
        this.slots--;
      },
      run: async () => {
        try {
          if (!(await authorize())) throw new Error("CONSENT_CHANGED");
          const result = await this.providers.get(settings.provider).transcribe({
            body,
            mimeType,
            language: settings.language,
            tenantId,
            connectionId: settings.connection_id,
            model: settings.model,
          });
          await complete(result.text.slice(0, 5000), result.model);
        } catch {
          await failed().catch(() => {});
        } finally {
          body.fill(0);
          this.slots--;
        }
      },
    });
    void this.drain();
  }
  async configuration(tenant: string) {
    const settings = await this.db.$transaction((tx) => this.settingsFor(tx, tenant));
    const connections = await this.db.aiConnection.findMany({
      where: { tenantId: tenant, active: true, archivedAt: null, provider: "OPENAI" },
      select: { id: true, name: true },
    });
    return { ...settings, connections, models: CALL_TRANSCRIPTION_MODELS };
  }
  async configure(
    tenant: string,
    value: {
      enabled: boolean;
      language: Settings["language"];
      automatic: boolean;
      retentionDays: number;
      provider?: string;
      connectionId?: string | null;
      model?: string | null;
    },
  ) {
    const provider = value.provider ?? "NATIVE";
    if (provider === "NATIVE" && value.enabled) localTranscriberUrl();
    if (provider === "OPENAI" && value.enabled) {
      if (
        !value.connectionId ||
        !CALL_TRANSCRIPTION_MODELS.includes(
          value.model as (typeof CALL_TRANSCRIPTION_MODELS)[number],
        ) ||
        !(await this.db.aiConnection.findFirst({
          where: {
            id: value.connectionId,
            tenantId: tenant,
            active: true,
            archivedAt: null,
            provider: "OPENAI",
          },
          select: { id: true },
        }))
      )
        throw new BadRequestException("Selecione uma conexão e um modelo de transcrição válidos.");
    }
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${tenant}),hashtext('call-transcription-settings'))`;
      const previous = await this.settingsFor(tx, tenant);
      await tx.$executeRaw`INSERT INTO trixus_chat_workspace.call_transcription_settings(tenant_id,enabled,language,automatic,retention_days,provider,connection_id,model) VALUES(${tenant},${value.enabled},${value.language},${value.automatic},${value.retentionDays},${provider},${provider === "OPENAI" ? value.connectionId : null},${provider === "OPENAI" ? value.model : null}) ON CONFLICT(tenant_id) DO UPDATE SET provider=EXCLUDED.provider,connection_id=EXCLUDED.connection_id,model=EXCLUDED.model,enabled=EXCLUDED.enabled,language=EXCLUDED.language,automatic=EXCLUDED.automatic,retention_days=EXCLUDED.retention_days,updated_at=CURRENT_TIMESTAMP`;
      if (
        !value.enabled ||
        previous.provider !== provider ||
        previous.connection_id !== (provider === "OPENAI" ? value.connectionId : null) ||
        previous.model !== (provider === "OPENAI" ? value.model : null)
      ) {
        await tx.$executeRaw`UPDATE trixus_chat_workspace.call_transcription_states SET requested=false,host_consent=false,guest_consent=false,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenant}`;
        await tx.$executeRaw`UPDATE trixus_chat_workspace.group_call_rooms SET transcription_requested=false,revision=revision+1 WHERE tenant_id=${tenant}`;
        await tx.$executeRaw`UPDATE trixus_chat_workspace.group_call_participants SET consent=false WHERE tenant_id=${tenant}`;
      }
    });
    return this.configuration(tenant);
  }
  private async ensure(tx: Prisma.TransactionClient, room: NativeCall, settings: Settings) {
    await tx.$executeRaw`INSERT INTO trixus_chat_workspace.call_transcription_states(tenant_id,call_id,requested) VALUES(${room.tenantId},${room.id},${settings.enabled && settings.automatic}) ON CONFLICT DO NOTHING`;
    const rows = await tx.$queryRaw<
      State[]
    >`SELECT requested,host_consent,guest_consent,revision FROM trixus_chat_workspace.call_transcription_states WHERE tenant_id=${room.tenantId} AND call_id=${room.id} FOR UPDATE`;
    return rows[0];
  }
  private async event(
    tx: Prisma.TransactionClient,
    room: NativeCall,
    role: "HOST" | "GUEST",
    text: string,
  ) {
    await this.messages.createSystemMessage(
      tx,
      room.conversationId,
      {
        tenantId: room.tenantId,
        ...(role === "HOST" ? { membershipId: room.hostMembershipId } : {}),
      } as AuthenticatedUser,
      `TRANSCRIÇÃO DA CHAMADA — ${role === "HOST" ? room.hostName : room.guestName}: ${text}`,
      new Date(),
      { updateConversation: false },
    );
  }
  async status(id: string, access: Access) {
    return this.calls.withParticipant(id, access, async (tx, room, role) => {
      const settings = await this.settingsFor(tx, room.tenantId),
        state = await this.ensure(tx, room, settings);
      await tx.$executeRaw`UPDATE trixus_chat_workspace.call_transcription_chunks SET status='FAILED',error='Processamento interrompido.',updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${room.tenantId} AND call_id=${id} AND status='PROCESSING' AND updated_at<CURRENT_TIMESTAMP-INTERVAL '3 minutes'`;
      const chunks = await tx.$queryRaw<
        Array<{
          speaker: string;
          sequence: number;
          start_ms: number;
          end_ms: number;
          status: string;
          content: string | null;
          error: string | null;
        }>
      >`SELECT speaker,sequence,start_ms,end_ms,status,content,error FROM trixus_chat_workspace.call_transcription_chunks WHERE tenant_id=${room.tenantId} AND call_id=${id} ORDER BY start_ms,speaker,sequence LIMIT 1440`;
      return {
        endedAt: room.endedAt,
        endReason: room.endReason,
        enabled: settings.enabled,
        provider:
          settings.provider === "OPENAI" ? "OpenAI (serviço externo)" : "Transcrição local TRIXUS",
        requested: state.requested,
        consented: role === "HOST" ? state.host_consent : state.guest_consent,
        active:
          settings.enabled &&
          state.requested &&
          state.host_consent &&
          state.guest_consent &&
          !room.endedAt,
        revision: state.revision,
        nextSequence:
          Math.max(0, ...chunks.filter((c) => c.speaker === role).map((c) => c.sequence)) + 1,
        chunks: role === "HOST" ? chunks : [],
      };
    });
  }
  async request(id: string, current: AuthenticatedUser, enabled: boolean) {
    await this.calls.withParticipant(id, { current }, async (tx, room) => {
      const settings = await this.settingsFor(tx, room.tenantId);
      if (!settings.enabled)
        throw new ServiceUnavailableException("A transcrição não está habilitada nesta empresa.");
      if (room.endedAt || room.expiresAt <= new Date())
        throw new BadRequestException("Chamada encerrada.");
      await this.ensure(tx, room, settings);
      await tx.$executeRaw`UPDATE trixus_chat_workspace.call_transcription_states SET requested=${enabled},host_consent=${enabled},guest_consent=false,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${room.tenantId} AND call_id=${id}`;
      await this.event(
        tx,
        room,
        "HOST",
        enabled
          ? "solicitou e autorizou a transcrição. Aguardando autorização do contato."
          : "interrompeu a transcrição.",
      );
    });
    return this.status(id, { current });
  }
  async consent(id: string, access: Access, accepted: boolean) {
    await this.calls.withParticipant(id, access, async (tx, room, role) => {
      if (room.endedAt) throw new BadRequestException("Chamada encerrada.");
      const settings = await this.settingsFor(tx, room.tenantId),
        state = await this.ensure(tx, room, settings);
      if (!settings.enabled || !state.requested)
        throw new BadRequestException("A transcrição não foi solicitada.");
      if (role === "HOST")
        await tx.$executeRaw`UPDATE trixus_chat_workspace.call_transcription_states SET host_consent=${accepted},revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${room.tenantId} AND call_id=${id}`;
      else
        await tx.$executeRaw`UPDATE trixus_chat_workspace.call_transcription_states SET guest_consent=${accepted},revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${room.tenantId} AND call_id=${id}`;
      await this.event(
        tx,
        room,
        role,
        accepted ? "autorizou a transcrição." : "retirou a autorização de transcrição.",
      );
    });
    return this.status(id, access);
  }
  async chunk(id: string, access: Access, input: AudioChunk) {
    if (input.endMs <= input.startMs || input.endMs - input.startMs > 15000)
      throw new BadRequestException("Duração do bloco inválida.");
    if (this.slots >= 4)
      throw new ServiceUnavailableException("Transcrição ocupada. A chamada continua normalmente.");
    if (
      !["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"].includes(
        input.mimeType,
      ) ||
      input.data.length > 700000 ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(input.data)
    )
      throw new BadRequestException("Bloco de áudio inválido.");
    const body = Buffer.from(input.data, "base64");
    if (!body.length || body.length > 512 * 1024 || body.toString("base64") !== input.data)
      throw new BadRequestException("Bloco de áudio inválido.");
    this.slots++;
    try {
      const job = await this.calls.withParticipant(
        id,
        access,
        async (tx, room, role) => {
          if (
            !room.startedAt ||
            (room.endedAt &&
              (Date.now() - room.endedAt.getTime() > 15000 ||
                !["HOST_ENDED", "GUEST_ENDED"].includes(room.endReason ?? ""))) ||
            room.expiresAt <= new Date() ||
            input.endMs >
              Math.max(0, (room.endedAt?.getTime() ?? Date.now()) - room.startedAt.getTime()) + 1000
          )
            throw new BadRequestException("Bloco fora do período da chamada.");
          const settings = await this.settingsFor(tx, room.tenantId),
            state = await this.ensure(tx, room, settings);
          if (!settings.enabled || !state.requested || !state.host_consent || !state.guest_consent)
            throw new BadRequestException("A transcrição exige autorização dos participantes.");
          const inserted = await tx.$queryRaw<
            Array<{ sequence: number }>
          >`INSERT INTO trixus_chat_workspace.call_transcription_chunks(tenant_id,call_id,speaker,sequence,start_ms,end_ms,revision,status,provider,model) VALUES(${room.tenantId},${id},${role},${input.sequence},${input.startMs},${input.endMs},${state.revision},'PROCESSING',${settings.provider},${settings.model ?? "whisper-tiny"}) ON CONFLICT DO NOTHING RETURNING sequence`;
          return inserted.length
            ? { tenantId: room.tenantId, role, revision: state.revision, settings }
            : null;
        },
        true,
      );
      if (job) {
        this.queue.push({
          dispose: () => {
            body.fill(0);
            this.slots--;
          },
          run: async () => {
            try {
              const authorization = await this.db.$queryRaw<
                Array<{ allowed: boolean }>
              >`SELECT s.requested AND s.host_consent AND s.guest_consent AND s.revision=${job.revision} AND c.enabled AS allowed FROM trixus_chat_workspace.call_transcription_states s JOIN trixus_chat_workspace.call_transcription_settings c ON c.tenant_id=s.tenant_id WHERE s.tenant_id=${job.tenantId} AND s.call_id=${id}`;
              if (!authorization[0]?.allowed)
                throw new Error("Autorização de transcrição encerrada.");
              const result = await this.providers.get(job.settings.provider).transcribe({
                body,
                mimeType: input.mimeType,
                language: job.settings.language,
                tenantId: job.tenantId,
                connectionId: job.settings.connection_id,
                model: job.settings.model,
              });
              await this.db
                .$executeRaw`UPDATE trixus_chat_workspace.call_transcription_chunks c SET status='READY',content=${result.text.slice(0, 5000)},error=NULL,model=${result.model},updated_at=CURRENT_TIMESTAMP FROM trixus_chat_workspace.call_transcription_states s WHERE c.tenant_id=${job.tenantId} AND c.call_id=${id} AND c.speaker=${job.role} AND c.sequence=${input.sequence} AND c.status='PROCESSING' AND s.tenant_id=c.tenant_id AND s.call_id=c.call_id AND s.revision=${job.revision} AND s.requested AND s.host_consent AND s.guest_consent AND EXISTS(SELECT 1 FROM trixus_chat_workspace.call_transcription_settings cfg WHERE cfg.tenant_id=c.tenant_id AND cfg.enabled)`;
              await this.db
                .$executeRaw`UPDATE trixus_chat_workspace.call_transcription_chunks SET status='FAILED',error='A autorização mudou durante o processamento.',updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${job.tenantId} AND call_id=${id} AND speaker=${job.role} AND sequence=${input.sequence} AND status='PROCESSING'`;
            } catch {
              await this.db
                .$executeRaw`UPDATE trixus_chat_workspace.call_transcription_chunks SET status='FAILED',error='Transcrição indisponível. A chamada foi preservada.',updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${job.tenantId} AND call_id=${id} AND speaker=${job.role} AND sequence=${input.sequence} AND status='PROCESSING'`.catch(
                () => {},
              );
            } finally {
              body.fill(0);
              this.slots--;
            }
          },
        });
        void this.drain();
      } else {
        body.fill(0);
        this.slots--;
      }
      return { accepted: true };
    } catch (error) {
      body.fill(0);
      this.slots--;
      throw error;
    }
  }
  private async drain() {
    if (this.working) return;
    this.working = true;
    try {
      while (this.queue.length) await this.queue.shift()!.run();
    } finally {
      this.working = false;
    }
  }
  async history(conversationId: string, current: AuthenticatedUser) {
    await this.messages.findVisibleConversation(this.db, conversationId, current);
    return this.db.nativeCall.findMany({
      where: { tenantId: current.tenantId, conversationId },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        id: true,
        mode: true,
        status: true,
        hostName: true,
        guestName: true,
        createdAt: true,
        startedAt: true,
        endedAt: true,
        endReason: true,
      },
    });
  }
  async historicalTranscript(conversationId: string, id: string, current: AuthenticatedUser) {
    await this.messages.findVisibleConversation(this.db, conversationId, current);
    const room = await this.db.nativeCall.findFirst({
      where: { id, tenantId: current.tenantId, conversationId },
      select: {
        id: true,
        mode: true,
        hostName: true,
        guestName: true,
        createdAt: true,
        startedAt: true,
        endedAt: true,
      },
    });
    if (!room) throw new BadRequestException("Chamada não encontrada.");
    const chunks = await this.db.$queryRaw<
      Array<{
        speaker: string;
        sequence: number;
        start_ms: number;
        end_ms: number;
        status: string;
        content: string | null;
        error: string | null;
      }>
    >`SELECT speaker,sequence,start_ms,end_ms,status,content,error FROM trixus_chat_workspace.call_transcription_chunks WHERE tenant_id=${current.tenantId} AND call_id=${id} ORDER BY start_ms,speaker,sequence LIMIT 1440`;
    const groupChunks = await this.db.$queryRaw<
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
    >`SELECT c.participant_id AS speaker,p.name AS "speakerName",c.sequence,c.start_ms,c.end_ms,c.status,c.content,c.error FROM trixus_chat_workspace.group_call_transcripts c JOIN trixus_chat_workspace.group_call_participants p ON p.tenant_id=c.tenant_id AND p.call_id=c.call_id AND p.id=c.participant_id WHERE c.tenant_id=${current.tenantId} AND c.call_id=${id} ORDER BY c.start_ms,c.participant_id,c.sequence LIMIT 5760`;
    return {
      room,
      chunks: [
        ...chunks.map((c) => ({
          ...c,
          speakerName: c.speaker === "HOST" ? room.hostName : room.guestName,
        })),
        ...groupChunks,
      ].sort((a, b) => a.start_ms - b.start_ms),
    };
  }
  private async retention() {
    await this.db
      .$executeRaw`UPDATE trixus_chat_workspace.call_transcription_chunks c SET content=NULL,error=NULL,status='EXPIRED',updated_at=CURRENT_TIMESTAMP FROM public.native_calls n LEFT JOIN trixus_chat_workspace.call_transcription_settings s ON s.tenant_id=n."tenantId" WHERE c.tenant_id=n."tenantId" AND c.call_id=n.id AND n."endedAt" IS NOT NULL AND n."endedAt"<CURRENT_TIMESTAMP-(COALESCE(s.retention_days,30)*INTERVAL '1 day') AND (c.content IS NOT NULL OR c.error IS NOT NULL)`;
  }
}
