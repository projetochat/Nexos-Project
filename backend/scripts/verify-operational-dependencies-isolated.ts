import "reflect-metadata";
import assert from "node:assert/strict";
import { Module } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import { mkdtemp, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer as tcpServer, connect } from "node:net";
import { createServer as httpServer } from "node:http";
import { once } from "node:events";
import { PrismaClient } from "../src/generated/prisma";
import { ServiceReadiness } from "../src/health/service-readiness.module";
import { createServiceApplication } from "../src/service-composition/http-application";
import {
  observerColumns,
  collectOperationalSnapshot,
  operationalSnapshotPrometheus,
} from "../../scripts/architecture/operational-snapshot.mjs";
@Module({})
class EmptyProofModule {}
async function main() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const originalUrl = new URL(process.env.DATABASE_URL!);
  assert.equal(originalUrl.hostname, "127.0.0.1");
  assert.equal(originalUrl.pathname, "/trixus_test_architecture");
  const db = new PrismaClient();
  const apps: Array<{ close(): Promise<void> }> = [];
  const servers: Array<ReturnType<typeof tcpServer>> = [];
  const sockets = new Set<ReturnType<typeof connect>>();
  let provider: ReturnType<typeof httpServer> | undefined;
  const folder = await mkdtemp(join(tmpdir(), "trixus-operational-proof-"));
  try {
    const [marker] = await db.$queryRaw<
      Array<{ marker: string }>
    >`SELECT current_setting('trixus.architecture_disposable',true) marker`;
    assert.equal(marker.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    const suffix = randomBytes(5).toString("hex");
    async function roleUrl(name: string, observer = false) {
      const role = `trixus_ops_${name}_${suffix}`,
        password = randomBytes(24).toString("hex");
      await db.$executeRawUnsafe(
        `CREATE ROLE "${role}" LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS PASSWORD '${password}'`,
      );
      await db.$executeRawUnsafe(`GRANT CONNECT ON DATABASE trixus_test_architecture TO "${role}"`);
      await db.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO "${role}"`);
      if (observer)
        for (const [table, columns] of Object.entries(observerColumns))
          await db.$executeRawUnsafe(
            `GRANT SELECT (${columns.map((value: string) => '"' + value + '"').join(",")}) ON "${table}" TO "${role}"`,
          );
      const url = new URL(originalUrl);
      url.username = role;
      url.password = password;
      url.searchParams.set("connection_limit", observer ? "1" : "2");
      return { role, url: url.toString() };
    }
    async function bridge(port: number) {
      const server = tcpServer((client) => {
        const peer = connect({ host: "127.0.0.1", port });
        sockets.add(client);
        sockets.add(peer);
        client.on("error", () => peer.destroy());
        peer.on("error", () => client.destroy());
        client.on("close", () => {
          sockets.delete(client);
          peer.destroy();
        });
        peer.on("close", () => {
          sockets.delete(peer);
          client.destroy();
        });
        client.pipe(peer).pipe(client);
      });
      servers.push(server);
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      return server;
    }
    const redis = await bridge(6379),
      scanner = await bridge(3310);
    let providerOk = true;
    provider = httpServer((_req, res) => {
      res.writeHead(providerOk ? 200 : 503);
      res.end();
    });
    provider.listen(0, "127.0.0.1");
    await once(provider, "listening");
    const primary = await roleUrl("primary"),
      other = await roleUrl("other");
    Object.assign(process.env, {
      DATABASE_URL: primary.url,
      TRIXUS_TECHNICAL_METRICS_ENABLED: "true",
      TRIXUS_METRICS_TOKEN: "d".repeat(64),
      REDIS_URL: `redis://127.0.0.1:${(redis.address() as { port: number }).port}`,
      TRIXUS_SCANNER_PROBE: `tcp://127.0.0.1:${(scanner.address() as { port: number }).port}`,
      TRIXUS_PROVIDER_PROBE: `http://127.0.0.1:${(provider.address() as { port: number }).port}/ready`,
      TRIXUS_STORAGE_PROBE: folder,
      TRIXUS_READINESS_PROBES: JSON.stringify([
        { name: "redis", kind: "redis", environment: "REDIS_URL" },
        { name: "scanner", kind: "clamd", environment: "TRIXUS_SCANNER_PROBE" },
        { name: "storage", kind: "directory", environment: "TRIXUS_STORAGE_PROBE" },
        { name: "transport", kind: "http", environment: "TRIXUS_PROVIDER_PROBE" },
      ]),
    });
    const app = await createServiceApplication(EmptyProofModule);
    apps.push(app);
    await app.listen(0, "127.0.0.1");
    const address = await app.getUrl();
    process.env.DATABASE_URL = other.url;
    delete process.env.TRIXUS_READINESS_PROBES;
    const independent = await createServiceApplication(EmptyProofModule);
    apps.push(independent);
    await independent.listen(0, "127.0.0.1");
    const otherAddress = await independent.getUrl();
    const check = async (status: number, dependency?: string) => {
      const response = await fetch(address + "/api/health/ready");
      assert.equal(response.status, status);
      const body = await response.json();
      if (dependency)
        assert.equal(
          (await app.get(ServiceReadiness).snapshot()).checks[dependency],
          status === 200 ? "ok" : "unavailable",
        );
      assert.equal((await fetch(otherAddress + "/api/health/ready")).status, 200);
      assert.equal((await fetch(address + "/api/health/live")).status, 200);
      return body;
    };
    await check(200);
    providerOk = false;
    await check(503, "transport");
    providerOk = true;
    await check(200, "transport");
    await rename(folder, folder + "-held");
    await check(503, "storage");
    await rename(folder + "-held", folder);
    await check(200, "storage");
    await new Promise<void>((done) => redis.close(() => done()));
    await check(503, "redis");
    redis.listen(Number(new URL(process.env.REDIS_URL!).port), "127.0.0.1");
    await once(redis, "listening");
    await check(200, "redis");
    await new Promise<void>((done) => scanner.close(() => done()));
    await check(503, "scanner");
    scanner.listen(Number(new URL(process.env.TRIXUS_SCANNER_PROBE!).port), "127.0.0.1");
    await once(scanner, "listening");
    await check(200, "scanner");
    await db.$executeRawUnsafe(`ALTER ROLE "${primary.role}" NOLOGIN`);
    await db.$queryRawUnsafe(
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename=$1",
      primary.role,
    );
    await check(503, "database");
    await db.$executeRawUnsafe(`ALTER ROLE "${primary.role}" LOGIN`);
    await check(200, "database");
    assert.equal((await fetch(address + "/internal/metrics")).status, 404);
    const metrics = await (
      await fetch(address + "/internal/metrics", {
        headers: { authorization: "Bearer " + "d".repeat(64) },
      })
    ).text();
    assert.match(metrics, /trixus_dependency_ready\{dependency="redis"\} 1/);
    assert.match(metrics, /trixus_service_ready 1/);
    const observer = await roleUrl("observer", true);
    const observerDb = new PrismaClient({ datasources: { db: { url: observer.url } } });
    try {
      const snapshot = await collectOperationalSnapshot(observerDb);
      assert.equal(snapshot.schemaVersion, 1);
      const encoded = JSON.stringify(snapshot);
      assert.ok(!encoded.includes("payload") || encoded.includes("excludes"));
      assert.ok(!encoded.includes("tenantId"));
      await assert.rejects(() =>
        observerDb.$queryRawUnsafe("SELECT payload FROM outbox_events LIMIT 1"),
      );
      await assert.rejects(() =>
        observerDb.$executeRawUnsafe("UPDATE outbox_events SET attempts=0"),
      );
      assert.ok(typeof operationalSnapshotPrometheus(snapshot) === "string");
      console.log(JSON.stringify({ observerSnapshot: snapshot }));
    } finally {
      await observerDb.$disconnect();
    }
    provider.closeAllConnections();
    await new Promise<void>((done) => provider.close(() => done()));
    console.log(
      JSON.stringify({
        result: "OPERATIONAL_DEPENDENCIES_ISOLATED_PASSED",
        checks: [
          "real Redis and ClamAV through disconnected/restored local transport",
          "private storage path unavailable/restored without deleting contents",
          "HTTP transport 503 then recovery",
          "only owned PostgreSQL login revoked/backends disconnected then restored",
          "independent domain remains ready; liveness retained",
          "private dependency metrics; read-only column-scoped observer",
        ],
        scope:
          "synthetic owned resources; does not certify live providers, VPS capacity, all worker flags or consumer cutover",
      }),
    );
  } finally {
    if (provider?.listening) {
      provider.closeAllConnections();
      await new Promise<void>((done) => provider!.close(() => done()));
    }
    for (const app of apps.reverse()) await app.close();
    for (const socket of sockets) socket.destroy();
    for (const server of servers)
      if (server.listening) await new Promise<void>((done) => server.close(() => done()));
    await db.$disconnect();
    await rm(folder, { recursive: true, force: true });
    await rm(folder + "-held", { recursive: true, force: true });
  }
}
main().catch((error) => {
  console.error(
    JSON.stringify({
      name: error?.name,
      code: error?.code,
      assertion: error instanceof assert.AssertionError ? error.message : undefined,
      frames: String(error?.stack ?? "")
        .split("\n")
        .slice(1, 3),
    }),
  );
  console.error("OPERATIONAL_DEPENDENCIES_ISOLATED_FAILED");
  process.exitCode = 1;
});
