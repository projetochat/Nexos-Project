import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import { MessagesService } from "./messages.service";
import type { AuthenticatedUser } from "../auth/auth.types";
type Transcript = {
  status: "processing" | "ready" | "failed";
  content: string | null;
  error: string | null;
};
@Injectable()
export class AudioTranscriptionService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(MessagesService) private readonly messages: MessagesService,
  ) {}
  private async authorize(conversationId: string, messageId: string, current: AuthenticatedUser) {
    const message = await this.messages.get(conversationId, messageId, current);
    if (
      !["audio", "voice"].includes(message.type) ||
      message.direction !== "inbound" ||
      message.deleted_for_everyone
    )
      throw new BadRequestException("Esta mensagem não possui áudio recebido disponível.");
  }
  async status(conversationId: string, messageId: string, current: AuthenticatedUser) {
    await this.authorize(conversationId, messageId, current);
    await this.db.$executeRaw(
      Prisma.sql`UPDATE trixus_chat_workspace.audio_transcriptions SET status='failed',error='A transcrição foi interrompida. Tente novamente.' WHERE tenant_id=${current.tenantId} AND message_id=${messageId} AND status='processing' AND updated_at < CURRENT_TIMESTAMP - INTERVAL '3 minutes'`,
    );
    const rows = await this.db.$queryRaw<Transcript[]>(
      Prisma.sql`SELECT status,content,error FROM trixus_chat_workspace.audio_transcriptions WHERE tenant_id=${current.tenantId} AND message_id=${messageId}`,
    );
    return rows[0] ?? null;
  }
  async start(conversationId: string, messageId: string, current: AuthenticatedUser) {
    await this.authorize(conversationId, messageId, current);
    const url = process.env.TRIXUS_LOCAL_TRANSCRIBER_URL;
    if (!url)
      throw new ServiceUnavailableException(
        "Transcrição local indisponível. O áudio original continua disponível.",
      );
    const target = new URL(url);
    if (
      !["localhost", "127.0.0.1", "trixus-audio-transcriber"].includes(target.hostname) ||
      target.protocol !== "http:" ||
      target.username ||
      target.password ||
      target.pathname !== "/"
    )
      throw new ServiceUnavailableException("Configuração do transcritor local inválida.");
    const attemptId = randomUUID();
    const claim = await this.db.$queryRaw<Array<{ message_id: string }>>(
      Prisma.sql`INSERT INTO trixus_chat_workspace.audio_transcriptions(tenant_id,message_id,status,attempt_id) VALUES(${current.tenantId},${messageId},'processing',${attemptId}) ON CONFLICT(tenant_id,message_id) DO UPDATE SET status='processing',attempt_id=EXCLUDED.attempt_id,content=NULL,error=NULL,updated_at=CURRENT_TIMESTAMP WHERE audio_transcriptions.status='failed' RETURNING message_id`,
    );
    if (!claim[0]) return this.status(conversationId, messageId, current);
    void (async () => {
      try {
        const media = await this.messages.downloadMedia(conversationId, messageId, current);
        if (media.body.length > 25 * 1024 * 1024)
          throw new Error("O áudio excede o limite de 25 MB para transcrição local.");
        const response = await fetch(new URL("transcribe", target), {
          method: "POST",
          headers: { "Content-Type": media.mimeType },
          body: new Uint8Array(media.body),
          signal: AbortSignal.timeout(120000),
          redirect: "error",
        });
        if (!response.ok)
          throw new Error(
            response.status === 429
              ? "O transcritor local está ocupado. Tente novamente em instantes."
              : "Não foi possível transcrever este áudio.",
          );
        const result = (await response.json()) as { text?: unknown };
        if (typeof result.text !== "string" || result.text.length > 100000)
          throw new Error("A transcrição retornou um resultado inválido.");
        await this.db.$executeRaw(
          Prisma.sql`UPDATE trixus_chat_workspace.audio_transcriptions SET status='ready',content=${result.text.trim()},error=NULL,updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${current.tenantId} AND message_id=${messageId} AND status='processing' AND attempt_id=${attemptId}`,
        );
      } catch (error) {
        const detail =
          error instanceof Error && error.message.startsWith("O ")
            ? error.message
            : "Não foi possível transcrever este áudio. Tente novamente.";
        await this.db
          .$executeRaw(
            Prisma.sql`UPDATE trixus_chat_workspace.audio_transcriptions SET status='failed',error=${detail},updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${current.tenantId} AND message_id=${messageId} AND status='processing' AND attempt_id=${attemptId}`,
          )
          .catch(() => {});
      }
    })();
    return { status: "processing" as const, content: null, error: null };
  }
}
