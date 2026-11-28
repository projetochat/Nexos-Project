import "reflect-metadata";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHmac, randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { PrismaClient } from "../src/generated/prisma";
import { processingProofDatabase } from "./processing-proof-profile";
import { DirectoryRemoteBridge } from "../src/directory/directory-remote-bridge";
import { DirectoryEventOutboxWorker } from "../src/messaging/directory-event-outbox.worker";
async function main() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const target = new URL(process.env.DATABASE_URL!);
  assert.equal(target.hostname, "127.0.0.1");
  assert.equal(target.pathname, "/trixus_test_architecture");
  const db = new PrismaClient();
  let peer: PrismaClient | undefined;
  let release: () => void = () => undefined;
  let received: () => void = () => undefined;
  let hold = true,
    calls = 0;
  const secret = "owned-directory-bridge-proof-32chars";
  const admitted = new Promise<void>((r) => {
    received = r;
  });
  const block = new Promise<void>((r) => {
    release = r;
  });
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part.toString();
    const signature = createHmac("sha256", secret)
      .update(req.headers["x-trixus-time"] + "." + req.headers["x-trixus-nonce"] + "." + body)
      .digest("hex");
    assert.equal(req.headers["x-trixus-signature"], signature);
    calls++;
    received();
    if (hold) await block;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ accepted: true }));
  });
  try {
    const [marker] = await db.$queryRaw<
      Array<{ marker: string }>
    >`SELECT current_setting('trixus.architecture_disposable',true) marker`;
    assert.equal(marker.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const tenant = await db.tenant.create({
      data: { name: "Directory proof", slug: "directory-cas-" + randomUUID() },
    });
    peer = new PrismaClient({
      datasourceUrl: await processingProofDatabase(db, "directory-events"),
    });
    const bridge = new DirectoryRemoteBridge(
        new ConfigService({
          TRIXUS_DIRECTORY_BRIDGE_URL: `http://127.0.0.1:${address.port}`,
          TRIXUS_DIRECTORY_BRIDGE_SECRET: secret,
        }),
        peer as never,
      ),
      worker = new DirectoryEventOutboxWorker(peer as never, bridge);
    const event = await db.outboxEvent.create({
      data: {
        tenantId: tenant.id,
        type: "directory.event.publish.requested",
        aggregateId: randomUUID(),
        payload: {
          operation: "event.contact",
          input: { tenantId: tenant.id, contactId: randomUUID() },
        },
        createdAt: new Date("2000-01-01Z"),
      },
    });
    const pending = worker.processPending(1);
    await admitted;
    const current = await db.outboxEvent.findUniqueOrThrow({ where: { id: event.id } });
    const successorStamp = new Date(current.processingAt!.getTime() + 10000);
    await db.outboxEvent.update({
      where: { id: event.id },
      data: { processingAt: successorStamp, attempts: { increment: 1 } },
    });
    let stopped = false;
    const stopping = worker.onModuleDestroy().then(() => {
      stopped = true;
    });
    await Promise.resolve();
    assert.equal(stopped, false);
    release();
    await pending;
    await stopping;
    const protectedRow = await db.outboxEvent.findUniqueOrThrow({ where: { id: event.id } });
    assert.equal(protectedRow.status, "PROCESSING");
    assert.equal(protectedRow.processingAt!.getTime(), successorStamp.getTime());
    assert.equal(protectedRow.attempts, 2);
    assert.equal(calls, 1);
    hold = false;
    const inline = await db.outboxEvent.create({
      data: {
        tenantId: tenant.id,
        type: "directory.event.publish.requested",
        aggregateId: randomUUID(),
        payload: {
          operation: "event.contact",
          input: { tenantId: tenant.id, contactId: randomUUID() },
        },
      },
    });
    await bridge.flushEvents([inline.id]);
    assert.equal(
      (await db.outboxEvent.findUniqueOrThrow({ where: { id: inline.id } })).status,
      "PROCESSED",
    );
    assert.equal(calls, 2);
    console.log(
      JSON.stringify({
        restrictedSqlAndSignedHttp: true,
        lateCompletionCannotOverwriteSuccessor: true,
        drainWaitsForAdmittedHttp: true,
        inlineProducerFlush: true,
        syntheticEndpointOnly: true,
      }),
    );
  } finally {
    release();
    await new Promise<void>((r) => server.close(() => r()));
    await peer?.$disconnect();
    await db.$disconnect();
  }
}
void main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
