import { ServiceUnavailableException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { AiCredentialEncryptionService } from "../ai/ai-credential-encryption.service";
import type { CallAudioInput, CallTranscriptionProvider } from "./call-transcription-provider";
export const CALL_TRANSCRIPTION_MODELS = [
  "gpt-transcribe",
  "gpt-4o-transcribe",
  "gpt-4o-mini-transcribe",
  "whisper-1",
] as const;
/** Fixed official audio endpoint. Reuses scoped encrypted universal connections, never a supplied URL. */
export class OpenAiCallTranscriptionProvider implements CallTranscriptionProvider {
  readonly id = "OPENAI";
  constructor(
    private readonly db: PrismaService,
    private readonly credentials: AiCredentialEncryptionService,
  ) {}
  async transcribe(input: CallAudioInput) {
    if (
      !input.tenantId ||
      !input.connectionId ||
      !CALL_TRANSCRIPTION_MODELS.includes(input.model as (typeof CALL_TRANSCRIPTION_MODELS)[number])
    )
      throw new ServiceUnavailableException("Conexão de transcrição indisponível.");
    const connection = await this.db.aiConnection.findFirst({
      where: {
        id: input.connectionId,
        tenantId: input.tenantId,
        active: true,
        archivedAt: null,
        provider: "OPENAI",
      },
    });
    if (!connection) throw new ServiceUnavailableException("Conexão de transcrição indisponível.");
    const form = new FormData();
    const extension = input.mimeType.includes("mp4")
      ? "mp4"
      : input.mimeType.includes("ogg")
        ? "ogg"
        : "webm";
    form.append(
      "file",
      new Blob([new Uint8Array(input.body)], { type: input.mimeType }),
      "trecho." + extension,
    );
    form.append("model", input.model!);
    if (input.language !== "auto") form.append("language", input.language);
    const response = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(60000),
      headers: {
        Authorization:
          "Bearer " +
          this.credentials.decrypt(connection, input.tenantId, connection.id, connection.provider),
      },
      body: form,
    });
    if (!response.ok) throw new ServiceUnavailableException("Transcrição indisponível.");
    const reader = response.body?.getReader();
    if (!reader) throw new ServiceUnavailableException("Resposta de transcrição inválida.");
    let bytes = 0;
    const parts: Uint8Array[] = [];
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.length;
        if (bytes > 32000) throw new Error("response limit");
        parts.push(chunk.value);
      }
      const value = JSON.parse(Buffer.concat(parts).toString("utf8"));
      if (typeof value.text !== "string" || value.text.length > 5000)
        throw new Error("response text");
      return { text: value.text, model: input.model! };
    } finally {
      await reader.cancel().catch(() => {});
      for (const part of parts) part.fill(0);
    }
  }
}
