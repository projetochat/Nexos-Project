import { apiRequest, trixusApiBaseUrl } from "@/lib/trixus-api";
export type GroupParticipant = {
  id: string;
  name: string;
  role: "HOST" | "GUEST";
  status: "REQUESTED" | "APPROVED" | "REFUSED" | "LEFT";
  revision: number;
  joined: boolean;
};
export type GroupCallState = {
  id: string;
  transport: "SFU";
  mode: "VIDEO";
  hostName: string;
  guestName: string;
  hostJoinedAt?: string | null;
  startedAt: string | null;
  endedAt: string | null;
  expiresAt: string;
  participantId: string | null;
  admission: "INVITED" | "REQUESTED" | "APPROVED" | "REFUSED" | "LEFT";
  revision: number;
  instanceName?: string;
  logoUrl?: string | null;
  protocol?: string | null;
  participants: GroupParticipant[];
  endpoint?: string;
  mediaToken?: string;
  participantToken?: string;
  transcriptionRequested: boolean;
};
export function groupCallTransport(id: string, guestToken?: () => string) {
  if (!/^[a-f0-9-]{36}$/i.test(id)) throw new Error("Chamada inválida.");
  const path = `/${guestToken ? "public" : "chat"}/calls/${id}/group`;
  async function request<T>(suffix: string, body?: unknown): Promise<T> {
    const init: RequestInit = {
      signal: AbortSignal.timeout(15000),
      ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
    };
    if (!guestToken) return apiRequest<T>(path + suffix, init);
    const response = await fetch(trixusApiBaseUrl() + path + suffix, {
      ...init,
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + guestToken() },
    });
    if (!response.ok)
      throw new Error(
        response.status === 404
          ? "Convite inválido ou chamada encerrada."
          : "Não foi possível concluir esta ação na chamada.",
      );
    return response.json();
  }
  return {
    state: () => request<GroupCallState>(""),
    request: (requestToken: string, name: string) =>
      request<GroupCallState>("/request", { requestToken, name }),
    join: () => request<GroupCallState>("/join", {}),
    decide: (participantId: string, revision: number, accepted: boolean) =>
      request<GroupCallState>("/admission", { participantId, revision, accepted }),
    end: () => request(guestToken ? "/leave" : "/end", {}),
  };
}
