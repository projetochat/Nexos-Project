import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
/** Server-only grants. Browser input never chooses the SFU destination or room identity. */
export const GROUP_CALL_MAX_PARTICIPANTS = 10;
export function sfuRoomName(tenantId: string, callId: string) {
  if (!/^[a-f0-9-]{36}$/i.test(tenantId) || !/^[a-f0-9-]{36}$/i.test(callId))
    throw new Error("INVALID_CALL_IDENTITY");
  return `trixus-${tenantId}-${callId}`;
}
export function sfuPublicEndpoint(value: string, trixusOrigin: string) {
  const endpoint = new URL(value),
    origin = new URL(trixusOrigin);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
  if (
    endpoint.username ||
    endpoint.password ||
    endpoint.hash ||
    endpoint.search ||
    (!local && endpoint.protocol !== "wss:") ||
    (local && !["ws:", "wss:"].includes(endpoint.protocol)) ||
    !(endpoint.hostname === origin.hostname || endpoint.hostname.endsWith("." + origin.hostname))
  )
    throw new Error("INVALID_OWN_SFU_ENDPOINT");
  return endpoint.href;
}
export function sfuJwt(
  key: string,
  secret: string,
  identity: string,
  grant: Record<string, unknown>,
  name?: string,
  now = Date.now(),
) {
  if (
    !/^[A-Za-z0-9_-]{8,100}$/.test(key) ||
    secret.length < 32 ||
    !identity ||
    identity.length > 180
  )
    throw new Error("INVALID_SFU_AUTHORITY");
  const encode = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const payload = {
    iss: key,
    sub: identity,
    nbf: Math.floor(now / 1000) - 5,
    exp: Math.floor(now / 1000) + 60,
    jti: randomUUID(),
    ...(name ? { name: name.slice(0, 80) } : {}),
    video: grant,
  };
  const unsigned = encode({ alg: "HS256", typ: "JWT" }) + "." + encode(payload);
  return unsigned + "." + createHmac("sha256", secret).update(unsigned).digest("base64url");
}
export function participantGrant(room: string) {
  return {
    roomJoin: true,
    room,
    canPublish: true,
    canSubscribe: true,
    canPublishData: false,
    canUpdateOwnMetadata: false,
    canPublishSources: ["camera", "microphone", "screen_share", "screen_share_audio"],
  };
}
export function validateSfuParticipantToken(
  token: string,
  key: string,
  secret: string,
  established = false,
  now = Date.now(),
) {
  if (token.length > 12000) throw new Error("INVALID_MEDIA_TOKEN");
  const parts = token.split(".");
  if (parts.length !== 3 || !parts.every((p) => /^[A-Za-z0-9_-]+$/.test(p)))
    throw new Error("INVALID_MEDIA_TOKEN");
  const signature = createHmac("sha256", secret)
      .update(parts[0] + "." + parts[1])
      .digest(),
    received = Buffer.from(parts[2], "base64url");
  if (signature.length !== received.length || !timingSafeEqual(signature, received))
    throw new Error("INVALID_MEDIA_TOKEN");
  const header = JSON.parse(Buffer.from(parts[0], "base64url").toString()),
    payload = JSON.parse(Buffer.from(parts[1], "base64url").toString());
  if (
    header.alg !== "HS256" ||
    header.typ !== "JWT" ||
    payload.iss !== key ||
    typeof payload.sub !== "string" ||
    !/^[a-f0-9-]{36}$/i.test(payload.sub) ||
    typeof payload.nbf !== "number" ||
    payload.nbf > Math.floor(now / 1000) ||
    typeof payload.exp !== "number" ||
    (!established && payload.exp <= Math.floor(now / 1000)) ||
    payload.video?.roomJoin !== true ||
    typeof payload.video.room !== "string" ||
    payload.video.roomAdmin ||
    payload.video.roomCreate
  )
    throw new Error("INVALID_MEDIA_TOKEN");
  return { identity: payload.sub as string, room: payload.video.room as string };
}
