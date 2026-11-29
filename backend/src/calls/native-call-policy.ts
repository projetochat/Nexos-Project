import { createHash, createHmac, randomBytes } from "node:crypto";
import { BadRequestException } from "@nestjs/common";
export const CALL_INVITE_MS = 10 * 60_000;
export const CALL_MAX_MS = 60 * 60_000;
export const callToken = () => randomBytes(32).toString("base64url");
export const callTokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
export function validCallToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(token);
}
export function callSignal(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new BadRequestException("Sinal de chamada inválido.");
  const v = value as Record<string, unknown>;
  if (v.type === "offer" || v.type === "answer") {
    if (
      Object.keys(v).some((k) => !["type", "sdp"].includes(k)) ||
      typeof v.sdp !== "string" ||
      !v.sdp.startsWith("v=0") ||
      v.sdp.length > 65536
    )
      throw new BadRequestException("Descrição de mídia inválida.");
    return { type: v.type, sdp: v.sdp };
  }
  if (v.type === "candidate") {
    if (
      Object.keys(v).some(
        (k) => !["type", "candidate", "sdpMid", "sdpMLineIndex", "usernameFragment"].includes(k),
      ) ||
      typeof v.candidate !== "string" ||
      v.candidate.length > 2048 ||
      (v.sdpMid != null && (typeof v.sdpMid !== "string" || v.sdpMid.length > 64)) ||
      (v.sdpMLineIndex != null &&
        (!Number.isInteger(v.sdpMLineIndex) ||
          Number(v.sdpMLineIndex) < 0 ||
          Number(v.sdpMLineIndex) > 16)) ||
      (v.usernameFragment != null &&
        (typeof v.usernameFragment !== "string" || v.usernameFragment.length > 256))
    )
      throw new BadRequestException("Candidato de mídia inválido.");
    return {
      type: "candidate",
      candidate: v.candidate,
      sdpMid: v.sdpMid ?? null,
      sdpMLineIndex: v.sdpMLineIndex ?? null,
      usernameFragment: v.usernameFragment ?? null,
    };
  }
  throw new BadRequestException("Tipo de sinal inválido.");
}
export function callPublicUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new BadRequestException("Endereço da sala não configurado.");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  if (
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    u.pathname !== "/" ||
    (u.protocol !== "https:" && !(local && u.protocol === "http:"))
  )
    throw new BadRequestException("A sala exige um endereço HTTPS seguro.");
  return u;
}
export function turnCredentials(secret: string, callId: string, role: string, expiresAt: Date) {
  const username = `${Math.floor(expiresAt.getTime() / 1000)}:${callId}:${role}`;
  return { username, credential: createHmac("sha1", secret).update(username).digest("base64") };
}

/** Restrict instance branding to embedded raster images, the own origin and existing WhatsApp photo CDNs. */
export function safeCallLogo(logo: string | null | undefined, origin: string) {
  if (!logo) return null;
  if (logo.length <= 1000000 && /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(logo))
    return logo;
  try {
    const url = new URL(logo);
    if (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      (/(^|\.)pps\.whatsapp\.net$|(^|\.)fbcdn\.net$/.test(url.hostname) ||
        url.hostname === new URL(origin).hostname)
    )
      return url.href;
  } catch {
    /* Preserve the existing fallback when this operation fails. */
  }
  return null;
}
