import "reflect-metadata";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { PrismaClient } from "../src/generated/prisma";
import { processingProofDatabase } from "./processing-proof-profile";
import {
  collectLoginMetrics,
  dispatchLoginMetrics,
  enqueueLoginMetric,
  readUnifiedLoginCounts,
  signLoginMetricRequest,
  tenantMetricKey,
} from "../src/login-metrics";
async function main() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  const db = new PrismaClient();
  const peers: PrismaClient[] = [];
  let originalNames: Array<{ id: string; name: string }> = [];
  try {
    const [marker] = await db.$queryRaw<
      Array<{ marker: string }>
    >`SELECT current_setting('trixus.architecture_disposable',true) marker`;
    assert.equal(marker.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    const suffix = randomBytes(6).toString("hex"),
      sourceId = "proof" + suffix,
      key = randomBytes(24).toString("hex"),
      startAt = "2026-01-01T00:00:00.000Z";
    // Existing exporter intentionally refuses ambiguous normalized tenant names.
    // Make only this owned synthetic fixture unambiguous, then restore every name.
    originalNames = await db.tenant.findMany({ select: { id: true, name: true } });
    for (const tenant of originalNames)
      await db.tenant.update({ where: { id: tenant.id }, data: { name: "fixture-" + tenant.id } });
    const tenant = await db.tenant.create({
        data: { name: "metrics-" + suffix, slug: "metrics-" + suffix },
      }),
      tenantKey = tenantMetricKey(tenant.name);
    const config = new ConfigService({
      TRIXUS_LOGIN_METRICS_ENABLED: "true",
      TRIXUS_LOGIN_METRICS_SOURCE_ID: sourceId,
      TRIXUS_LOGIN_METRICS_ENVIRONMENT: "local",
      TRIXUS_LOGIN_METRICS_KEY: key,
      TRIXUS_LOGIN_METRICS_START_AT: startAt,
      TRIXUS_LOGIN_METRICS_COLLECTOR: "true",
      TRIXUS_LOGIN_METRICS_PEERS_JSON: JSON.stringify({
        [sourceId]: { key, environment: "local", tenantKeys: [tenantKey], startAt },
        [sourceId + "hml"]: { key, environment: "homologation", tenantKeys: [tenantKey], startAt },
        [sourceId + "prod"]: { key, environment: "production", tenantKeys: [tenantKey], startAt },
      }),
    });
    const collector = new PrismaClient({
        datasourceUrl: await processingProofDatabase(db, "login-metrics-collector"),
      }),
      processor = new PrismaClient({
        datasourceUrl: await processingProofDatabase(db, "login-metrics-processor"),
      });
    peers.push(collector, processor);
    const audit = { id: randomUUID(), createdAt: new Date() },
      path = "/api/login-metrics/v1/events",
      body = {
        tenants: [{ id: tenant.id, key: tenantKey }],
        events: [
          {
            eventId: audit.id,
            tenantId: tenant.id,
            tenantKey,
            occurredAt: audit.createdAt.toISOString(),
          },
        ],
        pending: 0,
        observedAt: new Date().toISOString(),
      };
    const signed = signLoginMetricRequest({ sourceId, key }, path, body);
    assert.deepEqual(await collectLoginMetrics(collector as never, config, path, body, signed), {
      accepted: 1,
    });
    await assert.rejects(
      collectLoginMetrics(collector as never, config, path, body, signed),
      /REPLAY/,
    );
    await assert.rejects(
      collectLoginMetrics(collector as never, config, path, body, {
        ...signLoginMetricRequest({ sourceId, key }, path, body),
        "x-login-signature": "0".repeat(64),
      }),
      /AUTH_INVALID/,
    );
    assert.deepEqual(
      await collectLoginMetrics(
        collector as never,
        config,
        path,
        body,
        signLoginMetricRequest({ sourceId, key }, path, body),
      ),
      { accepted: 1 },
    );
    await enqueueLoginMetric(db as never, audit, tenant, config);
    assert.deepEqual(await dispatchLoginMetrics(processor as never, config), {
      status: "available",
      processed: 1,
    });
    assert.equal(await db.loginMetricEvent.count({ where: { sourceId, eventId: audit.id } }), 1);
    assert.equal(
      (
        await readUnifiedLoginCounts(
          collector as never,
          config,
          [tenant],
          new Date(startAt),
          new Date(Date.now() + 1000),
        )
      ).status,
      "unavailable",
    );
    for (const source of [sourceId + "hml", sourceId + "prod"]) {
      const empty = { ...body, events: [], observedAt: new Date().toISOString() };
      await collectLoginMetrics(
        collector as never,
        config,
        path,
        empty,
        signLoginMetricRequest({ sourceId: source, key }, path, empty),
      );
    }
    const counts = await readUnifiedLoginCounts(
      collector as never,
      config,
      [tenant],
      new Date(startAt),
      new Date(Date.now() + 1000),
    );
    assert.equal(counts.status, "available");
    assert.equal(counts.countsByTenant[0].total, 1);
    console.log(
      JSON.stringify({
        restrictedCollectorAndProcessor: true,
        signatureAndReplayRejected: true,
        oneCanonicalMetricAfterDuplicateAndExport: true,
        countsVerified: true,
        externalNetwork: false,
        syntheticFixtureNamesRestored: true,
      }),
    );
  } finally {
    for (const tenant of originalNames)
      await db.tenant.update({ where: { id: tenant.id }, data: { name: tenant.name } });
    await Promise.all(peers.map((p) => p.$disconnect()));
    await db.$disconnect();
  }
}
void main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
