import { createHash, randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "../generated/prisma";
type Db = PrismaClient | Prisma.TransactionClient;
export type DeliveryClaim = {
  id: string;
  tenantId: string;
  eventId: string;
  subscriber: string;
  aggregateKey: string;
  sequence: bigint;
  version: number;
  checksum: string;
  attempts: number;
  processingToken: string;
};
export function eventChecksum(payload: unknown): string {
  const sort = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(sort)
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.entries(v)
              .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
              .map(([k, x]) => [k, sort(x)]),
          )
        : v;
  return createHash("sha256")
    .update(JSON.stringify(sort(payload)))
    .digest("hex");
}
/** Receipt per subscriber, ordered per aggregate. No generic PROCESSED fanout inference. */
export class EventDeliveryLedger {
  constructor(private readonly db: PrismaClient) {}
  async enqueue(
    tx: Db,
    input: {
      tenantId: string;
      eventId: string;
      subscriber: string;
      aggregateKey: string;
      version: number;
      payload: unknown;
    },
  ) {
    const checksum = eventChecksum(input.payload);
    await tx.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify([input.tenantId, input.subscriber, input.eventId])},0))::text`,
    );
    const existing = await tx.$queryRaw<
      Array<{ checksum: string; aggregateKey: string; version: number }>
    >(
      Prisma.sql`SELECT checksum,"aggregateKey",version FROM processor_event_deliveries WHERE "tenantId"=${input.tenantId} AND subscriber=${input.subscriber} AND "eventId"=${input.eventId}`,
    );
    if (existing[0]) {
      if (
        existing[0].checksum !== checksum ||
        existing[0].aggregateKey !== input.aggregateKey ||
        existing[0].version !== input.version
      )
        throw Error("EVENT_ID_PAYLOAD_REUSED");
      return;
    }
    const [cursor] = await tx.$queryRaw<Array<{ sequence: bigint }>>(
      Prisma.sql`INSERT INTO processor_aggregate_cursors("tenantId",subscriber,"aggregateKey",sequence) VALUES(${input.tenantId},${input.subscriber},${input.aggregateKey},1) ON CONFLICT("tenantId",subscriber,"aggregateKey") DO UPDATE SET sequence=processor_aggregate_cursors.sequence+1 RETURNING sequence`,
    );
    await tx.$executeRaw(
      Prisma.sql`INSERT INTO processor_event_deliveries(id,"tenantId","eventId",subscriber,"aggregateKey",sequence,version,checksum) VALUES(${randomUUID()},${input.tenantId},${input.eventId},${input.subscriber},${input.aggregateKey},${cursor.sequence},${input.version},${checksum}) ON CONFLICT("tenantId",subscriber,"eventId") DO NOTHING`,
    );
    const [saved] = await tx.$queryRaw<Array<{ checksum: string }>>(
      Prisma.sql`SELECT checksum,"aggregateKey",version FROM processor_event_deliveries WHERE "tenantId"=${input.tenantId} AND subscriber=${input.subscriber} AND "eventId"=${input.eventId}`,
    );
    if (saved?.checksum !== checksum) throw Error("EVENT_ID_PAYLOAD_REUSED");
  }
  async claim(
    tenantId: string,
    subscriber: string,
    eventId: string,
    safeReplay = false,
  ): Promise<DeliveryClaim | null> {
    return this.db.$transaction(async (tx) => {
      // Unknown external effects never become retryable merely because a lease expired.
      await tx.$executeRaw(
        Prisma.sql`UPDATE processor_event_deliveries SET status=CASE WHEN attempts>=25 THEN 'REJECTED' ELSE ${safeReplay ? "PENDING" : "UNKNOWN"} END,"processingToken"=NULL,"processingUntil"=NULL,"lastErrorCode"='INTERRUPTED_DELIVERY',"updatedAt"=clock_timestamp() WHERE "tenantId"=${tenantId} AND subscriber=${subscriber} AND status='PROCESSING' AND "processingUntil"<clock_timestamp()`,
      );
      const rows = await tx.$queryRaw<DeliveryClaim[]>(
        Prisma.sql`SELECT d.* FROM processor_event_deliveries d WHERE d."tenantId"=${tenantId} AND d.subscriber=${subscriber} AND d."eventId"=${eventId} AND d.status='PENDING' AND d."availableAt"<=clock_timestamp() AND d.attempts<25 AND NOT EXISTS(SELECT 1 FROM processor_event_deliveries p WHERE p."tenantId"=d."tenantId" AND p.subscriber=d.subscriber AND p."aggregateKey"=d."aggregateKey" AND p.sequence<d.sequence AND p.status NOT IN ('DELIVERED','SKIPPED')) FOR UPDATE OF d SKIP LOCKED`,
      );
      const row = rows[0];
      if (!row) return null;
      if (row.version !== 1) {
        await tx.$executeRaw(
          Prisma.sql`UPDATE processor_event_deliveries SET status='REJECTED',"lastErrorCode"='UNSUPPORTED_VERSION',"updatedAt"=clock_timestamp() WHERE id=${row.id}`,
        );
        return null;
      }
      const token = randomUUID();
      await tx.$executeRaw(
        Prisma.sql`UPDATE processor_event_deliveries SET status='PROCESSING',attempts=attempts+1,"processingToken"=${token},"processingUntil"=clock_timestamp()+interval '60 seconds',"updatedAt"=clock_timestamp() WHERE id=${row.id}`,
      );
      return { ...row, processingToken: token, attempts: row.attempts + 1 };
    });
  }
  async acknowledge(claim: DeliveryClaim, apply?: (tx: Prisma.TransactionClient) => Promise<void>) {
    return this.db.$transaction(async (tx) => {
      const [own] = await tx.$queryRaw<DeliveryClaim[]>(
        Prisma.sql`SELECT * FROM processor_event_deliveries WHERE id=${claim.id} AND "tenantId"=${claim.tenantId} AND subscriber=${claim.subscriber} AND status='PROCESSING' AND "processingToken"=${claim.processingToken} AND "processingUntil">clock_timestamp() FOR UPDATE`,
      );
      if (!own) throw Error("DELIVERY_CLAIM_LOST");
      if (
        own.eventId !== claim.eventId ||
        own.checksum !== claim.checksum ||
        own.version !== claim.version ||
        own.aggregateKey !== claim.aggregateKey ||
        own.sequence !== claim.sequence
      )
        throw Error("DELIVERY_CLAIM_IMMUTABLE_MISMATCH");
      const receipts = await tx.$queryRaw<Array<{ checksum: string }>>(
        Prisma.sql`SELECT checksum FROM processor_inbox_receipts WHERE "tenantId"=${claim.tenantId} AND subscriber=${claim.subscriber} AND "eventId"=${claim.eventId}`,
      );
      if (receipts[0] && receipts[0].checksum !== claim.checksum)
        throw Error("INBOX_PAYLOAD_MISMATCH");
      if (!receipts.length) {
        if (apply) await apply(tx);
        await tx.$executeRaw(
          Prisma.sql`INSERT INTO processor_inbox_receipts("tenantId",subscriber,"eventId",checksum) VALUES(${claim.tenantId},${claim.subscriber},${claim.eventId},${claim.checksum})`,
        );
      }
      await tx.$executeRaw(
        Prisma.sql`UPDATE processor_event_deliveries SET status='DELIVERED',"acknowledgedAt"=clock_timestamp(),"processingToken"=NULL,"processingUntil"=NULL,"updatedAt"=clock_timestamp() WHERE id=${claim.id}`,
      );
      return { duplicate: receipts.length > 0 };
    });
  }
  async status(tenantId: string, subscriber: string, eventId: string) {
    const [row] = await this.db.$queryRaw<Array<{ status: string; lastErrorCode: string | null }>>(
      Prisma.sql`SELECT status,"lastErrorCode" FROM processor_event_deliveries WHERE "tenantId"=${tenantId} AND subscriber=${subscriber} AND "eventId"=${eventId}`,
    );
    return row;
  }
  async fail(
    claim: DeliveryClaim,
    code: string,
    outcome: "before-effect" | "unknown" | "permanent",
    safeReplay = false,
  ) {
    const status =
      outcome === "permanent"
        ? "REJECTED"
        : outcome === "unknown" && !safeReplay
          ? "UNKNOWN"
          : claim.attempts >= 25
            ? "REJECTED"
            : "PENDING";
    return this.db.$executeRaw(
      Prisma.sql`UPDATE processor_event_deliveries SET status=${status},"lastErrorCode"=${code.slice(0, 100)},"availableAt"=clock_timestamp()+interval '1 second',"processingToken"=NULL,"processingUntil"=NULL,"updatedAt"=clock_timestamp() WHERE id=${claim.id} AND "tenantId"=${claim.tenantId} AND subscriber=${claim.subscriber} AND status='PROCESSING' AND "processingToken"=${claim.processingToken}`,
    );
  }
}
