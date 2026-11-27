import { ConflictException } from "@nestjs/common";
import { Prisma, ProtocolModule, ProtocolFormat } from "../generated/prisma";
import type { ProtocolNumberingConfig, ProtocolNumberingTransaction } from "./protocol-numbering";
export const MAX_PROTOCOL_SEQUENCE = 2147483647;
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function protocolAdvanceUnavailableReason(config: ProtocolNumberingConfig) {
  if (config.format !== ProtocolFormat.CUSTOM) return undefined;
  const pieces = (config.customPattern || "{SEQ}").split(/(\{YEAR\}|\{MONTH\}|\{DATE\}|\{SEQ\})/);
  const numericRuns: string[][] = [];
  let run: string[] = [];
  for (const piece of pieces) {
    if (/[^0-9]/.test(piece) && !/^\{(?:YEAR|MONTH|DATE|SEQ)\}$/.test(piece)) {
      numericRuns.push(run);
      run = [];
    } else run.push(piece);
  }
  numericRuns.push(run);
  return numericRuns.some(
    (parts) =>
      parts.includes("{SEQ}") && parts.some((part) => part === "{YEAR}" || part === "{DATE}"),
  )
    ? "Para avançar com segurança, use um separador não numérico entre o ano/data e o sequencial no formato personalizado."
    : undefined;
}
/** Bound parameters, only the two fixed business tables are interpolated. */
export function protocolIssuedPattern(config: ProtocolNumberingConfig, at: Date) {
  const year = String(at.getUTCFullYear()),
    month = String(at.getUTCMonth() + 1).padStart(2, "0"),
    day = String(at.getUTCDate()).padStart(2, "0");
  const y = config.reset === "NEVER" ? "(?:[0-9]{2}|[0-9]{4})" : `(?:${year}|${year.slice(-2)})`;
  const m = config.reset === "MONTHLY" || config.reset === "DAILY" ? month : "[0-9]{2}";
  const d = config.reset === "DAILY" ? day : "[0-9]{2}";
  const pattern =
    config.format === ProtocolFormat.YEAR_SEQUENCE
      ? "{YEAR}.{SEQ}"
      : config.format === ProtocolFormat.YEAR_MONTH_SEQUENCE
        ? "{YEAR}.{MONTH}.{SEQ}"
        : config.format === ProtocolFormat.DATE_SEQUENCE
          ? "{DATE}.{SEQ}"
          : config.format === ProtocolFormat.CUSTOM
            ? config.customPattern || "{SEQ}"
            : "{SEQ}";
  let first = true;
  return (
    "^" +
    pattern
      .split(/(\{YEAR\}|\{MONTH\}|\{DATE\}|\{SEQ\})/)
      .map((part) => {
        if (part === "{YEAR}") return y;
        if (part === "{MONTH}") return m;
        if (part === "{DATE}") return y + m + d;
        if (part === "{SEQ}") {
          if (first) {
            first = false;
            return "([0-9]+)";
          }
          return "\\1";
        }
        return escape(part);
      })
      .join("") +
    "$"
  );
}
export async function readProtocolFloor(
  tx: ProtocolNumberingTransaction,
  tenantId: string,
  config: ProtocolNumberingConfig,
  period: string,
  at: Date,
) {
  const counter = await tx.protocolSequenceCounter.findUnique({
    where: { tenantId_module_periodKey: { tenantId, module: config.module, periodKey: period } },
    select: { lastNumber: true },
  });
  const table =
    config.module === ProtocolModule.CHAT ? Prisma.raw('"conversations"') : Prisma.raw('"tickets"');
  const pattern = protocolIssuedPattern(config, at);
  const rows = await tx.$queryRaw<Array<{ maximum: Prisma.Decimal | number | string }>>(
    Prisma.sql`SELECT COALESCE(MAX(substring("protocol" FROM ${pattern})::numeric),0) AS maximum FROM ${table} WHERE "tenantId"=${tenantId} AND "protocol" ~ ${pattern}`,
  );
  const legacyTable =
    config.module === ProtocolModule.CHAT
      ? Prisma.raw('"conversation_protocol_counters"')
      : Prisma.raw('"ticket_protocol_counters"');
  const legacy =
    period === "GLOBAL"
      ? await tx.$queryRaw<Array<{ lastNumber: number }>>(
          Prisma.sql`SELECT "lastNumber" FROM ${legacyTable} WHERE "tenantId"=${tenantId}`,
        )
      : [];
  const oldTickets =
    config.module === ProtocolModule.TICKET && period === "GLOBAL"
      ? await tx.$queryRaw<Array<{ maximum: number }>>(
          Prisma.sql`SELECT COALESCE(MAX("number"),0) AS maximum FROM "tickets" WHERE "tenantId"=${tenantId}`,
        )
      : [];
  const current = Math.max(
    counter?.lastNumber ?? 0,
    Number(rows[0]?.maximum ?? 0),
    legacy[0]?.lastNumber ?? 0,
    oldTickets[0]?.maximum ?? 0,
  );
  if (!Number.isSafeInteger(current) || current < 0 || current > MAX_PROTOCOL_SEQUENCE)
    throw new ConflictException("O limite sequencial de protocolos foi atingido.");
  return current;
}
