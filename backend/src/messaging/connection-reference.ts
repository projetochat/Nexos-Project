export type ConnectionChannel = "wts" | "ig" | "tg" | "webchat";

/** Public references never change the provider instance key or transport credentials. */
export function formatChannelReference(
  channel: ConnectionChannel,
  identity: string | null | undefined,
  createdAt: Date | string,
) {
  const identifier =
    channel === "wts"
      ? identity?.replace(/\D/g, "")
      : identity?.trim().replace(/^@/, "").toLowerCase();
  const date = createdAt instanceof Date ? createdAt : new Date(createdAt);
  if (!identifier || !Number.isFinite(date.getTime())) return "Aguardando conexão";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const stamp = ["year", "month", "day", "hour", "minute"]
    .map((type) => parts.find((part) => part.type === type)?.value ?? "")
    .join("");
  const prefix = channel === "webchat" ? "Webchat" : channel;
  return `${prefix}-${identifier}-${stamp}`;
}

export function connectionReference(connection: {
  id: string;
  tenantId: string;
  ownerPhoneNormalized?: string | null;
  referenceFormatVersion?: number;
  createdAt?: Date | string;
}) {
  if (connection.referenceFormatVersion === 2 && connection.createdAt) {
    return formatChannelReference("wts", connection.ownerPhoneNormalized, connection.createdAt);
  }
  const phone = connection.ownerPhoneNormalized?.replace(/\D/g, "");
  return [connection.tenantId.slice(0, 8), phone, connection.id.slice(0, 8)]
    .filter(Boolean)
    .join("-");
}
