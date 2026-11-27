import { randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "../generated/prisma";

export type ProcessorIdentity = {
  ownerId: string;
  epoch: bigint;
  version: string;
  ttlSeconds: number;
};
export class ProcessorOwnership {
  readonly holderId = randomUUID();
  private lanes: string[] = [];
  constructor(
    private readonly db: PrismaClient,
    private readonly identity: ProcessorIdentity,
  ) {}
  async acquire(lanes: readonly string[]) {
    if (this.lanes.length || !lanes.length || new Set(lanes).size !== lanes.length)
      throw Error("PROCESSOR_LANES_INVALID");
    await this.db.$transaction(async (tx) => {
      for (const lane of [...lanes].sort()) {
        const [row] = await tx.$queryRaw<Array<{ ok: boolean }>>(
          Prisma.sql`SELECT public.processor_claim(${lane},${this.identity.ownerId},${this.identity.epoch},${this.holderId},${this.identity.version},${this.identity.ttlSeconds}::integer) AS ok`,
        );
        if (!row?.ok) throw Error("PROCESSOR_OWNERSHIP_DENIED:" + lane);
      }
    });
    this.lanes = [...lanes];
  }
  async renew() {
    return this.db.$transaction(async (tx) => {
      for (const lane of this.lanes) {
        const [row] = await tx.$queryRaw<Array<{ ok: boolean }>>(
          Prisma.sql`SELECT public.processor_renew(${lane},${this.identity.epoch},${this.holderId},${this.identity.ttlSeconds}::integer) AS ok`,
        );
        if (!row?.ok) throw Error("PROCESSOR_OWNERSHIP_LOST");
      }
    });
  }
  async drain(finished = false) {
    for (const lane of this.lanes) {
      const [row] = await this.db.$queryRaw<Array<{ ok: boolean }>>(
        Prisma.sql`SELECT public.processor_drain(${lane},${this.identity.epoch},${this.holderId},${finished}) AS ok`,
      );
      if (!row?.ok) throw Error("PROCESSOR_DRAIN_NOT_ACKNOWLEDGED");
    }
  }
}
