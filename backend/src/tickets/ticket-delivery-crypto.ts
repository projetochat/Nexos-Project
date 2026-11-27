import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { ServiceUnavailableException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
export type TicketDeliveryBox = {
  version: 1;
  kid: string;
  iv: string;
  tag: string;
  ciphertext: string;
};
function keyring(config: ConfigService) {
  try {
    const keys: unknown = JSON.parse(config.get<string>("TRIXUS_TICKETS_DELIVERY_KEYS_JSON") ?? "");
    const active = config.get<string>("TRIXUS_TICKETS_DELIVERY_ACTIVE_KEY_ID") ?? "";
    if (
      !keys ||
      typeof keys !== "object" ||
      Array.isArray(keys) ||
      !/^[A-Za-z0-9._-]{1,64}$/.test(active)
    )
      throw Error();
    const ring = new Map<string, Buffer>();
    for (const [kid, value] of Object.entries(keys)) {
      if (!/^[A-Za-z0-9._-]{1,64}$/.test(kid) || typeof value !== "string") throw Error();
      const key = Buffer.from(value, "base64");
      if (key.length !== 32 || key.toString("base64") !== value) throw Error();
      ring.set(kid, key);
    }
    if (!ring.has(active) || ring.size > 8) throw Error();
    return { ring, active };
  } catch {
    throw new ServiceUnavailableException({ code: "TICKET_DELIVERY_KEYRING_NOT_CONFIGURED" });
  }
}
function aad(tenantId: string, invitationId: string) {
  return Buffer.from(JSON.stringify(["ticket.portal.email.requested", 1, tenantId, invitationId]));
}
export function sealTicketDelivery(
  config: ConfigService,
  tenantId: string,
  invitationId: string,
  value: unknown,
): TicketDeliveryBox {
  const { ring, active } = keyring(config),
    iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", ring.get(active)!, iv);
  cipher.setAAD(aad(tenantId, invitationId));
  const body = Buffer.from(JSON.stringify(value));
  if (body.length > 131072)
    throw new ServiceUnavailableException({ code: "TICKET_DELIVERY_PAYLOAD_INVALID" });
  const encrypted = Buffer.concat([cipher.update(body), cipher.final()]);
  return {
    version: 1,
    kid: active,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ciphertext: encrypted.toString("base64"),
  };
}
export function openTicketDelivery<T>(
  config: ConfigService,
  tenantId: string,
  invitationId: string,
  box: TicketDeliveryBox,
): T {
  const { ring } = keyring(config);
  if (
    box?.version !== 1 ||
    !ring.has(box.kid) ||
    typeof box.ciphertext !== "string" ||
    box.ciphertext.length > 180000
  )
    throw Error("Invalid ticket delivery envelope");
  const iv = Buffer.from(box.iv, "base64"),
    tag = Buffer.from(box.tag, "base64");
  if (iv.length !== 12 || tag.length !== 16) throw Error("Invalid ticket delivery envelope");
  const cipher = createDecipheriv("aes-256-gcm", ring.get(box.kid)!, iv);
  cipher.setAAD(aad(tenantId, invitationId));
  cipher.setAuthTag(tag);
  return JSON.parse(
    Buffer.concat([cipher.update(Buffer.from(box.ciphertext, "base64")), cipher.final()]).toString(
      "utf8",
    ),
  ) as T;
}
