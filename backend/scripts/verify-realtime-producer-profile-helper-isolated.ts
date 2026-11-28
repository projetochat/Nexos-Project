import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { PrismaClient } from "../src/generated/prisma";
import { RealtimeIntentProducer } from "../src/realtime/realtime-intent.producer";

/** SQL capability fixture only: this READY row is not evidence of a release backfill/cutover. */
export async function verifyRealtimeProducerCapabilities(
  admin: PrismaClient,
  runtime: PrismaClient,
) {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const target = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(target.hostname, "127.0.0.1");
  assert.equal(target.pathname, "/trixus_test_architecture");
  const [marker] = await admin.$queryRaw<Array<{ marker: string }>>`
    SELECT current_setting('trixus.architecture_disposable',true) marker`;
  assert.equal(marker.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
  const tenant = await admin.tenant.findFirstOrThrow({ select: { id: true } });
  const subscriber = "realtime.transport.v1";
  const prior = await admin.processorSubscriberCheckpoint.findUnique({ where: { subscriber } });
  if (prior) assert.equal(prior.state, "READY");
  else
    await admin.processorSubscriberCheckpoint.create({
      data: {
        subscriber,
        state: "READY",
        sourceCount: 0n,
        receiptSha256: createHash("sha256").update("isolated SQL capability fixture").digest("hex"),
      },
    });
  const producer = new RealtimeIntentProducer(
    runtime as never,
    new ConfigService({ TRIXUS_REALTIME_ENABLED: "true", TRIXUS_EVENT_LEDGER_ENABLED: "true" }),
  );
  let eventId: string | undefined;
  try {
    const event = await producer.record({ tenantId: tenant.id }, "authorization.updated", {
      tenantId: tenant.id,
      reason: "isolated producer capability proof",
    });
    eventId = event.id;
    const delivery = await admin.processorEventDelivery.findFirstOrThrow({
      where: { tenantId: tenant.id, eventId, subscriber },
    });
    assert.equal(delivery.status, "PENDING");
    assert.equal(delivery.attempts, 0);
    assert.equal(delivery.processingToken, null);
    assert.equal(delivery.aggregateKey, "tenantId:" + tenant.id);
    assert.ok(delivery.sequence > 0n);
  } finally {
    await producer.onModuleDestroy();
    if (eventId) {
      await admin.processorEventDelivery.deleteMany({
        where: { tenantId: tenant.id, eventId, subscriber },
      });
      await admin.outboxEvent.delete({ where: { id: eventId } });
    }
    if (!prior) await admin.processorSubscriberCheckpoint.delete({ where: { subscriber } });
  }
}
