import { Inject, Injectable, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Prisma, PrismaClient } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import { EventDeliveryLedger } from "./event-delivery-ledger";
export const REALTIME_SUBSCRIBER = "realtime.transport.v1";
export async function assertSubscriberReady(
  db: PrismaClient | Prisma.TransactionClient,
  subscriber = REALTIME_SUBSCRIBER,
) {
  const rows = await db.$queryRaw<Array<{ state: string }>>(
    Prisma.sql`SELECT state FROM processor_subscriber_checkpoints WHERE subscriber=${subscriber}`,
  );
  if (rows[0]?.state !== "READY") throw Error("SUBSCRIBER_BACKFILL_REQUIRED");
}
/** Explicit release operation after old writers are retired. Never runs as an API startup backfill. */
export async function backfillRealtimeSubscriber(
  db: PrismaClient,
  retirementReceipt: string,
  batchSize = 250,
) {
  if (!/^[a-f0-9]{64}$/.test(retirementReceipt))
    throw Error("BACKFILL_RETIREMENT_RECEIPT_REQUIRED");
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1000)
    throw Error("BACKFILL_BATCH_INVALID");
  // One durable chunk per invocation; interruption resumes the same ordered cursor.
  // Writers remain denied until the final empty chunk commits READY.
  return db.$transaction(
    async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtext('trixus.realtime.subscriber-bootstrap.v1'))::text`,
      );
      const [prior] = await tx.$queryRaw<
        Array<{
          state: string;
          sourceCount: bigint;
          receiptSha256: string;
          cursorCreatedAt: Date | null;
          cursorId: string | null;
        }>
      >(
        Prisma.sql`SELECT * FROM processor_subscriber_checkpoints WHERE subscriber=${REALTIME_SUBSCRIBER} FOR UPDATE`,
      );
      if (prior?.receiptSha256 && prior.receiptSha256 !== retirementReceipt)
        throw Error("BACKFILL_RETIREMENT_RECEIPT_MISMATCH");
      if (prior?.state === "READY")
        return { complete: true, alreadyComplete: true, count: Number(prior.sourceCount) };
      if (!prior) {
        const [existing] = await tx.$queryRaw<Array<{ count: bigint }>>(
          Prisma.sql`SELECT count(*) FROM processor_event_deliveries WHERE subscriber=${REALTIME_SUBSCRIBER}`,
        );
        if (existing.count !== 0n)
          throw Error("SUBSCRIBER_PREMATURE_WRITES_REQUIRE_RECONCILIATION");
        await tx.$executeRaw(
          Prisma.sql`INSERT INTO processor_subscriber_checkpoints(subscriber,state,"receiptSha256","sourceCount") VALUES(${REALTIME_SUBSCRIBER},'BACKFILLING',${retirementReceipt},0)`,
        );
      }
      const events = await tx.outboxEvent.findMany({
        where: {
          type: "realtime.publish.requested.v1",
          status: { not: "PROCESSED" },
          ...(prior?.cursorCreatedAt && prior.cursorId
            ? {
                OR: [
                  { createdAt: { gt: prior.cursorCreatedAt } },
                  { createdAt: prior.cursorCreatedAt, id: { gt: prior.cursorId } },
                ],
              }
            : {}),
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: batchSize,
      });
      for (const event of events) {
        const payload = event.payload as { version?: number; target?: Record<string, string> };
        await new EventDeliveryLedger(db).enqueue(tx, {
          tenantId: event.tenantId,
          eventId: event.id,
          subscriber: REALTIME_SUBSCRIBER,
          aggregateKey: payload?.target
            ? Object.entries(payload.target).flat().join(":")
            : "invalid:" + event.id,
          version: payload?.version ?? 0,
          payload: event.payload,
        });
      }
      const last = events.at(-1),
        count = (prior?.sourceCount ?? 0n) + BigInt(events.length);
      if (last)
        await tx.$executeRaw(
          Prisma.sql`UPDATE processor_subscriber_checkpoints SET "sourceCount"=${count},"cursorCreatedAt"=${last.createdAt},"cursorId"=${last.id} WHERE subscriber=${REALTIME_SUBSCRIBER}`,
        );
      else
        await tx.$executeRaw(
          Prisma.sql`UPDATE processor_subscriber_checkpoints SET state='READY',"completedAt"=clock_timestamp() WHERE subscriber=${REALTIME_SUBSCRIBER}`,
        );
      return { complete: !last, alreadyComplete: false, count: Number(count) };
    },
    { maxWait: 5000, timeout: 60000 },
  );
}
@Injectable()
export class EventLedgerReadiness implements OnModuleInit {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}
  async onModuleInit() {
    if (this.config.get<string>("TRIXUS_EVENT_LEDGER_ENABLED") === "true")
      await assertSubscriberReady(this.db);
  }
}
