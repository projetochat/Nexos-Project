import type { IncomingMessage } from "node:http";
/** Capture exact signed bytes only for the official Meta webhook; never reserialize parsed JSON. */
export function captureMetaRawBody(
  req: IncomingMessage & { originalUrl?: string; rawBody?: Buffer },
  _res: unknown,
  buffer: Buffer,
) {
  if (!req.originalUrl?.startsWith("/api/webhooks/meta/")) return;
  if (buffer.length > 1048576) throw Error("META_WEBHOOK_BODY_LIMIT");
  req.rawBody = Buffer.from(buffer);
}
