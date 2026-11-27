import { ConflictException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { Prisma, ProtocolModule } from "../generated/prisma";
import {
  defaultProtocolConfig,
  protocolPeriodKey,
  readProtocolConfig,
} from "../common/protocol-numbering";
import { MAX_PROTOCOL_SEQUENCE, readProtocolFloor } from "../common/protocol-floor";

/** Read-only snapshot; no counter/configuration row is created by preflight. */
export async function readProtocolDefaultsRestoreState(
  tx: Pick<
    Prisma.TransactionClient,
    "tenantProtocolConfiguration" | "protocolSequenceCounter" | "$queryRaw"
  >,
  tenantId: string,
  module: ProtocolModule,
  at = new Date(),
) {
  const configuration = await readProtocolConfig(tx as never, tenantId, module);
  const expectedPeriodKey = protocolPeriodKey(configuration.reset, at);
  const target = defaultProtocolConfig(module);
  const [currentFloor, globalFloor, counters] = await Promise.all([
    readProtocolFloor(tx as never, tenantId, configuration, expectedPeriodKey, at),
    readProtocolFloor(tx as never, tenantId, target, "GLOBAL", at),
    tx.protocolSequenceCounter.aggregate({
      where: { tenantId, module },
      _max: { lastNumber: true },
    }),
  ]);
  const historicalFloor = counters._max.lastNumber ?? 0;
  const floor = Math.max(currentFloor, globalFloor, historicalFloor);
  if (!Number.isSafeInteger(floor) || floor < 0 || floor >= MAX_PROTOCOL_SEQUENCE)
    throw new ConflictException(
      "Não é possível restaurar o formato: o limite sequencial de protocolos foi atingido.",
    );
  // Include tenant+module as well as the configuration and every floor. A snapshot
  // from another tenant, module, period or pre-allocation state cannot be reused.
  const expectedSequenceState = createHash("sha256")
    .update(
      JSON.stringify({
        tenantId,
        module,
        configuration,
        expectedPeriodKey,
        currentFloor,
        globalFloor,
        historicalFloor,
      }),
    )
    .digest("hex");
  return {
    configuration,
    expectedPeriodKey,
    expectedSequenceState,
    nextSequence: floor + 1,
    previousNextSequence: currentFloor + 1,
    floor,
  };
}

export async function protocolDefaultsRestoreMetadata(
  tx: Parameters<typeof readProtocolDefaultsRestoreState>[0],
  tenantId: string,
  module: ProtocolModule,
) {
  try {
    const { expectedPeriodKey, expectedSequenceState, nextSequence } =
      await readProtocolDefaultsRestoreState(tx, tenantId, module);
    return { expectedPeriodKey, expectedSequenceState, nextSequence };
  } catch (error) {
    if (error instanceof ConflictException)
      return {
        unavailableReason:
          "Não é possível restaurar o formato sem ultrapassar o limite sequencial de protocolos.",
      };
    throw error;
  }
}
