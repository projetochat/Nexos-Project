import "reflect-metadata";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { PrismaClient } from "../src/generated/prisma";
import { provisionProcessor } from "../src/processing/ownership-operator";
import { processorOwnershipStatements } from "../../scripts/architecture/processor-ownership-profile.mjs";
import { identityMaintenanceProfileStatements } from "../../scripts/architecture/identity-maintenance-db-profile.mjs";
import { ticketsProcessorProfileStatements } from "../../scripts/architecture/tickets-processor-db-profile.mjs";
import { processingProofDatabase } from "./processing-proof-profile";
import {
  backfillRealtimeSubscriber,
  assertSubscriberReady,
} from "../src/processing/subscriber-checkpoint";
async function main() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  const db = new PrismaClient();
  const children: ChildProcess[] = [];
  const results: string[] = [];
  try {
    const [marker] = await db.$queryRaw<
      Array<{ marker: string }>
    >`SELECT current_setting('trixus.architecture_disposable',true) marker`;
    assert.equal(marker.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    // Exercise the same release prerequisite as a real ledger-enabled bootstrap.
    // This is an empty, uniquely marked disposable database, never a runtime startup repair.
    let checkpoint = await backfillRealtimeSubscriber(db, "c".repeat(64));
    while (!checkpoint.complete) checkpoint = await backfillRealtimeSubscriber(db, "c".repeat(64));
    await assertSubscriberReady(db);
    const suffix = randomBytes(6).toString("hex"),
      role = "trixus_processor_owner_boot_" + suffix,
      password = randomBytes(24).toString("hex"),
      retired = "trixus_retired_boot_" + suffix;
    await db.$executeRawUnsafe(`CREATE ROLE "${role}" LOGIN NOINHERIT PASSWORD '${password}'`);
    await db.$executeRawUnsafe(`CREATE ROLE "${retired}" NOLOGIN NOINHERIT`);
    await db.$executeRawUnsafe("REVOKE TEMP ON DATABASE trixus_test_architecture FROM PUBLIC");
    for (const sql of processorOwnershipStatements({ role, database: "trixus_test_architecture" }))
      await db.$executeRawUnsafe(sql);
    const controlUrl = new URL(url);
    controlUrl.username = role;
    controlUrl.password = password;
    const manifest = JSON.parse(
      readFileSync(resolve(__dirname, "../services.manifest.json"), "utf8"),
    );
    for (const [name, descriptor] of Object.entries(manifest.services) as Array<
      [string, { processorLanes?: string[]; ownershipLanes?: string[]; portEnvironment: string }]
    >) {
      const lanes = descriptor.processorLanes ?? descriptor.ownershipLanes;
      if (!lanes) continue;
      let epoch = 1n;
      const retiredRoles = [retired];
      for (const lane of lanes) {
        const [old] = await db.$queryRawUnsafe<Array<{ epoch: bigint; sqlRole: string }>>(
          'SELECT epoch,"sqlRole" FROM processor_ownership WHERE lane=$1',
          lane,
        );
        if (old) {
          assert.match(old.sqlRole, /^trixus_processor_owner_boot_[a-f0-9]+$/);
          await db.$executeRawUnsafe(`ALTER ROLE "${old.sqlRole}" NOLOGIN`);
          retiredRoles.push(old.sqlRole);
          epoch = old.epoch + 1n;
        }
      }
      for (const lane of lanes)
        await provisionProcessor(db, {
          lane,
          ownerId: "boot-proof",
          epoch,
          sqlRole: role,
          versions: ["N"],
          retiredRoles: [...new Set(retiredRoles)],
          retirementReceipt: "b".repeat(64),
        });
      let businessUrl: string;
      if (name === "identity-maintenance" || name === "tickets-processor") {
        const businessRole = "trixus_" + name.replaceAll("-", "_") + "_boot_" + suffix,
          businessPassword = randomBytes(24).toString("hex");
        await db.$executeRawUnsafe(
          `CREATE ROLE "${businessRole}" LOGIN NOINHERIT PASSWORD '${businessPassword}'`,
        );
        const statements =
          name === "identity-maintenance"
            ? identityMaintenanceProfileStatements({
                role: businessRole,
                database: "trixus_test_architecture",
                acknowledgeMaintenanceAuthority: true,
              })
            : ticketsProcessorProfileStatements({
                role: businessRole,
                database: "trixus_test_architecture",
                acknowledgeTicketsProcessorAuthority: true,
              });
        await db.$transaction(async (tx) => {
          for (const sql of statements) await tx.$executeRawUnsafe(sql);
        });
        const u = new URL(url);
        u.username = businessRole;
        u.password = businessPassword;
        businessUrl = u.toString();
      } else businessUrl = await processingProofDatabase(db, name);
      const limitedBusinessUrl = new URL(businessUrl);
      limitedBusinessUrl.searchParams.set("connection_limit", "2");
      const env = {
        ...process.env,
        DATABASE_URL: limitedBusinessUrl.toString(),
        TRIXUS_DATABASE_POOL_MAX: "2",
        TRIXUS_SERVICE_NAME: name,
        TRIXUS_TECHNICAL_METRICS_ENABLED: "true",
        TRIXUS_METRICS_TOKEN: "a".repeat(64),
        TRIXUS_PROCESSOR_OWNERSHIP_DATABASE_URL: controlUrl.toString(),
        TRIXUS_PROCESSOR_OWNER_ID: "boot-proof",
        TRIXUS_PROCESSOR_VERSION: "N",
        TRIXUS_SESSION_CLEANUP_OWNER: "identity-worker",
        TRIXUS_PROCESSOR_EPOCH: String(epoch),
        TRIXUS_PROCESSOR_LEASE_SECONDS: "5",
        TRIXUS_EVENT_LEDGER_ENABLED: "true",
        [descriptor.portEnvironment]: "0",
        TRIXUS_TASKS_WORKER_ENABLED: "false",
        TRIXUS_REALTIME_INTENT_PROCESSOR_ENABLED: "false",
        TRIXUS_LOGIN_METRICS_PROCESSOR_ENABLED: "false",
        TRIXUS_LOGIN_METRICS_ENABLED: "false",
        TRIXUS_SCHEDULE_PROCESSOR_ENABLED: "false",
        TRIXUS_SCHEDULE_POLLER_ENABLED: "false",
        TRIXUS_INACTIVITY_PROCESSOR_ENABLED: "false",
        TRIXUS_DIRECTORY_EVENT_WORKER_ENABLED: "false",
        TRIXUS_EVOLUTION_RECONCILIATION_ENABLED: "false",
        TRIXUS_CAMPAIGNS_PROCESSOR_ENABLED: "false",
        TRIXUS_CHAT_OUTBOUND_ENABLED: "false",
        TRIXUS_CHAT_MAINTENANCE_ENABLED: "false",
        TRIXUS_TICKETS_PROCESSOR_ENABLED: "false",
        TRIXUS_PENDING_STATUS_WORKER_ENABLED: "false",
      };
      const cp = spawn(
        process.execPath,
        [resolve(__dirname, `../dist-services/${name}/service-composition/${name}.main.js`)],
        { env, stdio: ["ignore", "pipe", "pipe"] },
      );
      children.push(cp);
      let output = "";
      await new Promise<void>((done, reject) => {
        const timeout = setTimeout(
          () => reject(Error("Prepared startup deadline: " + name + " " + output.slice(-3000))),
          20000,
        );
        const receive = (b: Buffer) => {
          output += b.toString();
          if (output.includes('"service":"' + name + '"')) {
            clearTimeout(timeout);
            done();
          }
        };
        cp.stdout!.on("data", receive);
        cp.stderr!.on("data", receive);
        cp.once("exit", (code) => {
          clearTimeout(timeout);
          reject(Error("Prepared startup exit " + name + ":" + code + " " + output.slice(-3000)));
        });
      });
      const line = output.split("\n").find((line) => line.startsWith('{"service":"' + name + '"'));
      const address = line ? (JSON.parse(line).url as string | undefined) : undefined;
      if (name !== "identity-maintenance") {
        assert.ok(address, "HTTP entry must report its bound address");
        assert.equal((await fetch(address + "/api/health/ready")).status, 200, name + " readiness");
        assert.equal((await fetch(address + "/internal/metrics")).status, 404);
        const metrics = await fetch(address + "/internal/metrics", {
          headers: { authorization: "Bearer " + "a".repeat(64) },
        });
        assert.equal(metrics.status, 200);
        const body = await metrics.text();
        assert.ok(body.includes("trixus_process_rss_bytes"));
        assert.ok(body.includes("trixus_event_loop_collection_active 1"));
        if (name === "tickets")
          assert.equal(
            (await fetch(address + "/socket.io/?EIO=4&transport=polling")).status,
            404,
            "Tickets must not own a websocket transport",
          );
      }
      // A second executable with the same version/role must fail before binding another port.
      const duplicate = spawn(
        process.execPath,
        [resolve(__dirname, `../dist-services/${name}/service-composition/${name}.main.js`)],
        { env, stdio: "ignore" },
      );
      children.push(duplicate);
      const duplicateCode = await new Promise<number | null>((resolve, reject) => {
        const timeout = setTimeout(() => {
          duplicate.kill("SIGKILL");
          reject(Error("Duplicate owner did not reject: " + name));
        }, 5000);
        duplicate.once("exit", (code) => {
          clearTimeout(timeout);
          resolve(code);
        });
        duplicate.once("error", (error) => {
          clearTimeout(timeout);
          reject(error);
        });
      });
      assert.equal(duplicateCode, 1, name + " accepted a second writer");
      assert.equal(cp.exitCode, null, name + " original owner affected by rejected duplicate");
      if (name === "identity-maintenance") {
        const [before] = await db.$queryRawUnsafe<Array<{ heartbeatAt: Date }>>(
          'SELECT "heartbeatAt" FROM processor_ownership WHERE lane=$1',
          lanes[0],
        );
        await delay(1800);
        assert.equal(cp.exitCode, null, "Context-only worker exited without a drain");
        const [after] = await db.$queryRawUnsafe<Array<{ heartbeatAt: Date }>>(
          'SELECT "heartbeatAt" FROM processor_ownership WHERE lane=$1',
          lanes[0],
        );
        assert.ok(after.heartbeatAt.getTime() > before.heartbeatAt.getTime());
      }
      const exit = once(cp, "exit");
      cp.kill("SIGTERM");
      const [code] = await Promise.race([
        exit,
        new Promise<never>((_, reject) => {
          const timer = setTimeout(() => reject(Error("Prepared drain deadline: " + name)), 20000);
          timer.unref();
        }),
      ]);
      assert.equal(code, 0, name + " shutdown " + output.slice(-1000));
      for (const lane of lanes) {
        const [state] = await db.$queryRawUnsafe<Array<{ state: string; holderId: string | null }>>(
          'SELECT state,"holderId" FROM processor_ownership WHERE lane=$1',
          lane,
        );
        assert.equal(state.state, "DRAINED", lane);
        assert.equal(state.holderId, null, lane);
      }
      results.push(name);
    }
    process.stdout.write(
      JSON.stringify({
        compiledEntrypoints: results,
        workers: results.filter((name) => manifest.services[name].processorLanes).length,
        apiOwners: results.filter((name) => manifest.services[name].ownershipLanes).length,
        lanes: (
          Object.values(manifest.services) as Array<{
            processorLanes?: string[];
            ownershipLanes?: string[];
          }>
        ).reduce(
          (count: number, descriptor) =>
            count + (descriptor.processorLanes ?? descriptor.ownershipLanes ?? []).length,
          0,
        ),
        restrictedBusinessCredentials: true,
        separateControlCredentials: true,
        realSigtermDrains: true,
        duplicateOwnersRejected: results.length,
        authenticatedMetricsExporters: results.filter((name) => name !== "identity-maintenance")
          .length,
        contextOnlyWorkerHeartbeatKeepsProcessAlive: true,
      }) + "\n",
    );
  } finally {
    for (const cp of children) if (cp.exitCode === null) cp.kill("SIGKILL");
    await db.$disconnect();
  }
}
void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
