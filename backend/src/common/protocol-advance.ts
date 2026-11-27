import { BadRequestException, ConflictException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { Prisma, ProtocolModule, ProtocolFormat } from "../generated/prisma";
import {
  formatProtocol,
  protocolPeriodKey,
  readProtocolConfig,
  storedProtocolReset,
  lockProtocolModule,
  type ProtocolNumberingConfig,
  type ProtocolNumberingTransaction,
} from "./protocol-numbering";
import {
  MAX_PROTOCOL_SEQUENCE,
  protocolAdvanceUnavailableReason,
  readProtocolFloor,
} from "./protocol-floor";
export {
  MAX_PROTOCOL_SEQUENCE,
  protocolAdvanceUnavailableReason,
  protocolIssuedPattern,
} from "./protocol-floor";
function stateHash(config: ProtocolNumberingConfig, period: string, current: number) {
  return createHash("sha256").update(JSON.stringify({ config, period, current })).digest("hex");
}
export async function readProtocolSequenceState(
  tx: ProtocolNumberingTransaction,
  tenantId: string,
  config: ProtocolNumberingConfig,
  at = new Date(),
) {
  const unavailable = protocolAdvanceUnavailableReason(config);
  if (unavailable) throw new BadRequestException(unavailable);
  const period = protocolPeriodKey(config.reset, at);
  const current = await readProtocolFloor(tx, tenantId, config, period, at);
  return {
    nextSequence: current + 1,
    sequencePeriodKey: period,
    sequenceState: stateHash(config, period, current),
    preview: formatProtocol(config, current + 1, at),
  };
}
/** Public GET metadata omits actionable tokens when no Int sequence can remain available. */
export async function readAvailableProtocolSequenceState(
  tx: ProtocolNumberingTransaction,
  tenantId: string,
  config: ProtocolNumberingConfig,
  at = new Date(),
) {
  const unavailable = protocolAdvanceUnavailableReason(config);
  if (unavailable)
    return {
      preview: formatProtocol(config, 1, at),
      sequenceAdvanceUnavailableReason: unavailable,
    };
  const state = await readProtocolSequenceState(tx, tenantId, config, at);
  return state.nextSequence > MAX_PROTOCOL_SEQUENCE
    ? {
        preview: "",
        sequenceAdvanceUnavailableReason: "O limite sequencial de protocolos foi atingido.",
      }
    : state;
}
export type AdvanceProtocolInput = {
  nextSequence: number;
  confirmSequenceAdvance?: boolean;
  expectedPeriodKey?: string;
  expectedSequenceState?: string;
};
export async function advanceProtocolSequence(
  tx: Prisma.TransactionClient,
  tenantId: string,
  config: ProtocolNumberingConfig,
  input: AdvanceProtocolInput,
  at = new Date(),
) {
  const unavailable = protocolAdvanceUnavailableReason(config);
  if (unavailable) throw new BadRequestException(unavailable);
  if (
    !Number.isInteger(input.nextSequence) ||
    input.nextSequence < 1 ||
    input.nextSequence > MAX_PROTOCOL_SEQUENCE
  )
    throw new BadRequestException("Informe um próximo número inteiro entre 1 e 2147483647.");
  if (input.confirmSequenceAdvance !== true)
    throw new BadRequestException("Confirme o avanço irreversível da sequência.");
  await lockProtocolModule(tx, tenantId, config.module);
  const period = protocolPeriodKey(config.reset, at);
  if (input.expectedPeriodKey !== period)
    throw new ConflictException("O período mudou. Atualize a configuração antes de avançar.");
  // Configuration upsert obtains a module-row lock, including initially absent defaults.
  // Concurrent configuration edits therefore cannot change formatting during this command.
  await tx.tenantProtocolConfiguration.upsert({
    where: { tenantId_module: { tenantId, module: config.module } },
    create: {
      tenantId,
      module: config.module,
      format: config.format,
      digits: config.digits,
      yearDigits: config.yearDigits ?? 4,
      reset: storedProtocolReset(config.format, config.reset),
      customPattern: config.customPattern,
    },
    update: {},
  });
  // Create/lock the very same row allocated by nextProtocol. Upsert obtains a row lock even when absent.
  await tx.protocolSequenceCounter.upsert({
    where: { tenantId_module_periodKey: { tenantId, module: config.module, periodKey: period } },
    create: { tenantId, module: config.module, periodKey: period, lastNumber: 0 },
    update: {},
  });
  await tx.$queryRaw(
    Prisma.sql`SELECT "lastNumber" FROM "protocol_sequence_counters" WHERE "tenantId"=${tenantId} AND "module"=${config.module}::"ProtocolModule" AND "periodKey"=${period} FOR UPDATE`,
  );
  const fresh = await readProtocolConfig(tx, tenantId, config.module);
  if (JSON.stringify(fresh) !== JSON.stringify(config))
    throw new ConflictException("A configuração mudou. Atualize antes de avançar.");
  const state = await readProtocolSequenceState(tx, tenantId, fresh, at);
  if (state.nextSequence > MAX_PROTOCOL_SEQUENCE)
    throw new ConflictException("O limite sequencial de protocolos foi atingido.");
  if (input.expectedSequenceState !== state.sequenceState)
    throw new ConflictException("A sequência mudou. Atualize antes de avançar.");
  if (input.nextSequence <= state.nextSequence)
    throw new ConflictException("O próximo número deve ser maior que a sequência atual.");
  const protocol = formatProtocol(fresh, input.nextSequence, at);
  if (protocol.length > 120)
    throw new BadRequestException("O protocolo excede o comprimento permitido.");
  const conflict =
    config.module === ProtocolModule.CHAT
      ? await tx.conversation.findFirst({ where: { tenantId, protocol }, select: { id: true } })
      : await tx.ticket.findFirst({ where: { tenantId, protocol }, select: { id: true } });
  if (conflict) throw new ConflictException("O número informado já foi emitido.");
  await tx.protocolSequenceCounter.update({
    where: { tenantId_module_periodKey: { tenantId, module: config.module, periodKey: period } },
    data: { lastNumber: input.nextSequence - 1 },
  });
  return {
    ...(await readProtocolSequenceState(tx, tenantId, fresh, at)),
    previousNextSequence: state.nextSequence,
  };
}

/** Caller must hold lockProtocolModule in the same transaction. Never delete counters. */
export async function migrateProtocolGlobalFloor(
  tx: Prisma.TransactionClient,
  tenantId: string,
  module: ProtocolModule,
  floor: number,
) {
  if (!Number.isSafeInteger(floor) || floor < 0 || floor >= MAX_PROTOCOL_SEQUENCE)
    throw new ConflictException("O limite sequencial de protocolos foi atingido.");
  const result = await tx.$queryRaw<Array<{ lastNumber: number }>>(Prisma.sql`
    INSERT INTO "protocol_sequence_counters" ("tenantId","module","periodKey","lastNumber","updatedAt")
    VALUES (${tenantId},${module}::"ProtocolModule",'GLOBAL',${floor},CURRENT_TIMESTAMP)
    ON CONFLICT ("tenantId","module","periodKey") DO UPDATE
    SET "lastNumber"=GREATEST("protocol_sequence_counters"."lastNumber",EXCLUDED."lastNumber"),"updatedAt"=CURRENT_TIMESTAMP
    WHERE "protocol_sequence_counters"."lastNumber"<${MAX_PROTOCOL_SEQUENCE}
    RETURNING "lastNumber"
  `);
  if (
    result.length !== 1 ||
    !Number.isSafeInteger(result[0].lastNumber) ||
    result[0].lastNumber < floor ||
    result[0].lastNumber >= MAX_PROTOCOL_SEQUENCE
  )
    throw new ConflictException("O limite sequencial de protocolos foi atingido.");
  return result[0].lastNumber;
}
