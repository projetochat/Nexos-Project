import { apiRequest, trixusApiBaseUrl } from "@/lib/trixus-api";
import type { CallSignal } from "./native-call-peer";
export type NativeCallRoom = {
  transport?: "P2P" | "SFU";
  id: string;
  mode: "AUDIO" | "VIDEO";
  status: string;
  hostName: string;
  guestName: string;
  hostJoined: boolean;
  guestJoined: boolean;
  hostJoinedAt?: string | null;
  startedAt: string | null;
  endedAt: string | null;
  expiresAt: string;
  iceServers: RTCIceServer[];
  admission?: "INVITED" | "REQUESTED" | "APPROVED" | "REFUSED" | "LEFT";
  admissionRevision?: number;
  instanceName?: string;
  logoUrl?: string | null;
  protocol?: string | null;
  endReason?: string | null;
  participantToken?: string;
};
export type CallTranscriptState = {
  endedAt: string | null;
  endReason: string | null;
  enabled: boolean;
  provider: string;
  requested: boolean;
  consented: boolean;
  active: boolean;
  revision: number;
  nextSequence: number;
  chunks: Array<{
    speaker: string;
    speakerName?: string;
    sequence: number;
    start_ms: number;
    end_ms: number;
    status: string;
    content: string | null;
    error: string | null;
  }>;
};
export type CallPoll = {
  room: NativeCallRoom;
  signals: Array<{ id: string; signal: CallSignal }>;
  cursor: string;
};
export function nativeCallTransport(id: string, guestToken?: () => string, group = false) {
  if (!/^[a-f0-9-]{36}$/i.test(id)) throw new Error("Chamada inválida.");
  const path = `/${guestToken ? "public" : "chat"}/calls/${id}${group ? "/group" : ""}`;
  async function request<T>(suffix: string, body?: unknown): Promise<T> {
    const init: RequestInit =
      body === undefined ? {} : { method: "POST", body: JSON.stringify(body) };
    if (!guestToken) return apiRequest<T>(path + suffix, init);
    const response = await fetch(trixusApiBaseUrl() + path + suffix, {
      ...init,
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${guestToken()}` },
    });
    if (!response.ok)
      throw new Error(
        response.status === 404
          ? "Convite inválido ou chamada encerrada."
          : "Não foi possível acessar a chamada.",
      );
    return response.json() as Promise<T>;
  }
  return {
    state: () => request<NativeCallRoom>(""),
    requestAdmission: (requestToken: string) =>
      request<NativeCallRoom>("/request", { requestToken }),
    decideAdmission: (accepted: boolean, revision: number) =>
      request<NativeCallRoom>("/admission", { accepted, revision }),
    transcript: () => request<CallTranscriptState>("/transcription"),
    requestTranscript: (enabled: boolean) =>
      request<CallTranscriptState>("/transcription/request", { enabled }),
    consentTranscript: (enabled: boolean) =>
      request<CallTranscriptState>("/transcription/consent", { enabled }),
    transcriptChunk: (chunk: unknown) =>
      request<{ accepted: boolean }>("/transcription/chunks", chunk),
    join: (connected = false) =>
      request<NativeCallRoom>("/join", connected ? { state: "connected" } : {}),
    poll: (cursor: string) => request<CallPoll>(`/signals?after=${encodeURIComponent(cursor)}`),
    signal: (signal: CallSignal) => request<{ accepted: boolean }>("/signals", { signal }),
    end: () => request<NativeCallRoom>("/end", {}),
    invite: (token: string, attemptId?: string) =>
      request<unknown>("/invite", { token, attemptId }),
  };
}
