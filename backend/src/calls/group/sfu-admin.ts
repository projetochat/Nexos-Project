import { GROUP_CALL_MAX_PARTICIPANTS, sfuJwt } from "./sfu-policy";
/** Talks only to the operator-configured private SFU. No cloud fallback or user-supplied URL. */
export class OwnSfuAdmin {
  private readonly endpoint: URL;
  constructor(
    endpoint: string,
    private readonly key: string,
    private readonly secret: string,
  ) {
    this.endpoint = new URL(endpoint);
    if (
      !["http:", "https:"].includes(this.endpoint.protocol) ||
      this.endpoint.username ||
      this.endpoint.password ||
      this.endpoint.search ||
      this.endpoint.hash ||
      this.endpoint.pathname !== "/"
    )
      throw new Error("INVALID_PRIVATE_SFU_ENDPOINT");
  }
  private async rpc(method: string, body: Record<string, unknown>, grant: Record<string, unknown>) {
    const token = sfuJwt(this.key, this.secret, "trixus-call-control", grant);
    const response = await fetch(new URL("/twirp/livekit.RoomService/" + method, this.endpoint), {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 404 && ["DeleteRoom", "RemoveParticipant"].includes(method))
        return {};
      throw new Error("OWN_SFU_CONTROL_UNAVAILABLE");
    }
    let size = 0;
    const chunks: Uint8Array[] = [];
    for await (const chunk of response.body ?? []) {
      size += chunk.length;
      if (size > 65536) throw new Error("OWN_SFU_RESPONSE_TOO_LARGE");
      chunks.push(chunk);
    }
    const data = Buffer.concat(chunks).toString("utf8");
    return JSON.parse(data || "{}") as Record<string, unknown>;
  }
  async ensure(room: string) {
    await this.rpc(
      "CreateRoom",
      {
        name: room,
        maxParticipants: GROUP_CALL_MAX_PARTICIPANTS,
        emptyTimeout: 120,
        departureTimeout: 20,
      },
      { roomCreate: true },
    );
  }
  async remove(room: string, identity: string) {
    await this.rpc("RemoveParticipant", { room, identity }, { roomAdmin: true, room });
  }
  async end(room: string) {
    await this.rpc("DeleteRoom", { room }, { roomCreate: true });
  }
}
