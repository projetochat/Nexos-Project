import "reflect-metadata";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { PrismaClient } from "../src/generated/prisma";
import { EventDeliveryLedger } from "../src/processing/event-delivery-ledger";
import { processingProofDatabase } from "./processing-proof-profile";
async function main() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  const db = new PrismaClient();
  let peer: PrismaClient | undefined;
  try {
    const [marker] = await db.$queryRaw<
      Array<{ marker: string }>
    >`SELECT current_setting('trixus.architecture_disposable',true) marker`;
    assert.equal(marker.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    const suffix = randomBytes(6).toString("hex"),
      tenant = await db.tenant.create({
        data: { name: "Atomic receipt proof", slug: "atomic-receipt-" + suffix },
      }),
      subscriber = "proof.atomic." + suffix;
    const source = await db.outboxEvent.create({
      data: {
        tenantId: tenant.id,
        type: "proof.atomic.v1",
        aggregateId: randomUUID(),
        payload: { version: 1, proof: true },
      },
    });
    peer = new PrismaClient({
      datasourceUrl: await processingProofDatabase(db, "realtime-processor"),
    });
    const ledger = new EventDeliveryLedger(peer);
    await peer.$transaction((tx) =>
      ledger.enqueue(tx, {
        tenantId: tenant.id,
        eventId: source.id,
        subscriber,
        aggregateKey: source.id,
        version: 1,
        payload: source.payload,
      }),
    );
    const claim = await ledger.claim(tenant.id, subscriber, source.id);
    assert.ok(claim);
    await assert.rejects(
      ledger.acknowledge(claim, async (tx) => {
        await tx.outboxEvent.update({
          where: { id: source.id },
          data: { status: "PROCESSED", attempts: { increment: 1 } },
        });
        throw Error("injected failure after SQL effect before receipt");
      }),
      /after SQL effect/,
    );
    const rolledBack = await db.outboxEvent.findUniqueOrThrow({ where: { id: source.id } });
    assert.equal(rolledBack.status, "PENDING");
    assert.equal(rolledBack.attempts, 0);
    assert.equal(
      await db.processorInboxReceipt.count({
        where: { tenantId: tenant.id, subscriber, eventId: source.id },
      }),
      0,
    );
    await ledger.acknowledge(claim, async (tx) => {
      await tx.outboxEvent.update({
        where: { id: source.id },
        data: { status: "PROCESSED", attempts: { increment: 1 } },
      });
    });
    // Discard the first return value: a restarted caller reclaims after losing ACK.
    assert.equal(await ledger.claim(tenant.id, subscriber, source.id), null);
    const committed = await db.outboxEvent.findUniqueOrThrow({ where: { id: source.id } });
    assert.equal(committed.status, "PROCESSED");
    assert.equal(committed.attempts, 1);
    assert.equal(
      await db.processorInboxReceipt.count({
        where: { tenantId: tenant.id, subscriber, eventId: source.id },
      }),
      1,
    );
    assert.equal((await ledger.status(tenant.id, subscriber, source.id))?.status, "DELIVERED");
    console.log(
      JSON.stringify({
        restrictedConsumer: true,
        realSqlEffectRolledBackWithReceipt: true,
        committedEffectAndReceiptAtomic: true,
        lostAckDuplicateDoesNotReapply: true,
        effectCount: 1,
      }),
    );
  } finally {
    await peer?.$disconnect();
    await db.$disconnect();
  }
}
void main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
