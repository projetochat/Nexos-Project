import { ServiceUnavailableException } from "@nestjs/common";
export type CallAudioInput = {
  body: Uint8Array;
  mimeType: string;
  language: "pt" | "en" | "es" | "auto";
  tenantId?: string;
  connectionId?: string | null;
  model?: string | null;
};
export interface CallTranscriptionProvider {
  readonly id: string;
  transcribe(input: CallAudioInput): Promise<{ text: string; model: string }>;
}
/** New plugins register an explicit audio contract; the media peer never depends on them. */
export class CallTranscriptionProviders {
  private readonly adapters = new Map<string, CallTranscriptionProvider>();
  register(provider: CallTranscriptionProvider) {
    if (this.adapters.has(provider.id)) throw new Error("Duplicate transcription provider");
    this.adapters.set(provider.id, provider);
  }
  get(id: string) {
    const provider = this.adapters.get(id);
    if (!provider)
      throw new ServiceUnavailableException(
        "Provedor de transcrição não disponível. A chamada continua normalmente.",
      );
    return provider;
  }
}
