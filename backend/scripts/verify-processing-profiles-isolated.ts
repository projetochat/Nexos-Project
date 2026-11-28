import "reflect-metadata";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PrismaClient } from "../src/generated/prisma";
import {
  processingProfiles,
  processingProfileStatements,
  assertProcessingSchema,
} from "../../scripts/architecture/processing-db-profiles.mjs";
import { reconcileMigrationExecutor } from "./reconcile-migration-executor.mjs";
import { withMigrationExecutorLock } from "./migration-executor-lock.mjs";
async function main() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const target = new URL(process.env.DATABASE_URL!);
  assert.equal(target.hostname, "127.0.0.1");
  assert.equal(target.pathname, "/trixus_test_architecture");
  const db = new PrismaClient();
  const results: string[] = [];
  const peers: PrismaClient[] = [];
  try {
    const [marker] = await db.$queryRaw<
      Array<{ marker: string }>
    >`SELECT current_setting('trixus.architecture_disposable',true) marker`;
    assert.equal(marker.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    await db.$executeRawUnsafe("REVOKE TEMP ON DATABASE trixus_test_architecture FROM PUBLIC");
    const suffix = randomBytes(5).toString("hex");
    for (const [service, profile] of Object.entries(processingProfiles) as Array<
      [
        string,
        {
          tables: Array<{
            table: string;
            grants: Record<string, string[]>;
            tableGrants?: string[];
          }>;
        },
      ]
    >) {
      assertProcessingSchema(
        readFileSync(resolve(__dirname, "../prisma/schema.prisma"), "utf8"),
        service,
      );
      const role = "trixus_" + service.replaceAll("-", "_") + "_" + suffix,
        password = randomBytes(24).toString("hex");
      await db.$executeRawUnsafe(
        `CREATE ROLE "${role}" LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${password}'`,
      );
      const statements = processingProfileStatements({
        role,
        database: "trixus_test_architecture",
        service,
        acknowledgeProcessingAuthority: true,
      });
      await db.$transaction(async (tx) => {
        for (const sql of statements) await tx.$executeRawUnsafe(sql);
      });
      const url = new URL(target);
      url.username = role;
      url.password = password;
      const peer = new PrismaClient({ datasourceUrl: url.toString() });
      peers.push(peer);
      assert.equal(
        (await peer.$queryRaw<Array<{ role: string }>>`SELECT session_user role`)[0].role,
        role,
      );
      for (const entry of profile.tables) {
        if (entry.grants.SELECT?.length)
          await peer.$queryRawUnsafe(
            `SELECT ${entry.grants.SELECT.map((c) => '"' + c + '"').join(",")} FROM "${entry.table}" LIMIT 0`,
          );
        for (const [privilege, columns] of Object.entries(entry.grants))
          for (const column of columns) {
            const [actual] = await peer.$queryRawUnsafe<Array<{ ok: boolean }>>(
              "SELECT has_column_privilege(session_user,$1,$2,$3) ok",
              entry.table,
              column,
              privilege,
            );
            assert.equal(
              actual.ok,
              true,
              service + ":" + entry.table + ":" + column + ":" + privilege,
            );
          }
      }
      await assert.rejects(peer.$queryRawUnsafe('SELECT "passwordHash" FROM users'));
      await assert.rejects(peer.$queryRawUnsafe("SELECT * FROM processor_ownership"));
      await assert.rejects(peer.$queryRawUnsafe("SELECT * FROM release_execution_guard"));
      await assert.rejects(
        peer.$queryRawUnsafe(
          "SELECT public.processor_claim('forbidden','forbidden',1,'forbidden','N',5)",
        ),
      );
      await assert.rejects(peer.$executeRawUnsafe("CREATE TABLE forbidden_runtime_ddl(id text)"));
      await assert.rejects(peer.$executeRawUnsafe("DELETE FROM processor_subscriber_checkpoints"));
      await assert.rejects(peer.$queryRawUnsafe("SELECT * FROM _prisma_migrations"));
      results.push(service);
      await peer.$disconnect();
    }
    // Retained failed migration guard is reconciled only after an explicit retired credential proof.
    let [held] = await db.$queryRawUnsafe<Array<{ holderId: string; executorRole: string }>>(
      "SELECT * FROM release_execution_guard WHERE id='single-release'",
    );
    if (!held?.holderId) {
      const releaseRole = "trixus_release_profile_" + suffix,
        password = randomBytes(24).toString("hex");
      await db.$executeRawUnsafe(
        `CREATE ROLE "${releaseRole}" LOGIN SUPERUSER NOINHERIT PASSWORD '${password}'`,
      );
      const releaseUrl = new URL(target);
      releaseUrl.username = releaseRole;
      releaseUrl.password = password;
      const releaseDb = new PrismaClient({ datasourceUrl: releaseUrl.toString() });
      try {
        await assert.rejects(
          withMigrationExecutorLock(releaseDb, async () => {
            throw Error("synthetic ambiguous release");
          }),
          /ambiguous/,
        );
      } finally {
        await releaseDb.$disconnect();
      }
      [held] = await db.$queryRawUnsafe<Array<{ holderId: string; executorRole: string }>>(
        "SELECT * FROM release_execution_guard WHERE id='single-release'",
      );
    }
    assert.ok(held.holderId);
    const retired = "trixus_release_retired_" + suffix;
    await db.$executeRawUnsafe(`CREATE ROLE "${retired}" NOLOGIN NOINHERIT`);
    await assert.rejects(
      reconcileMigrationExecutor(db, {
        expectedHolder: "wrong",
        retiredRoles: [retired],
        receiptSha256: "a".repeat(64),
      }),
      /HOLDER_MISMATCH/,
    );
    assert.match(held.executorRole, /^trixus_release_(ledger|profile)_[a-f0-9]+$/);
    await db.$executeRawUnsafe(`ALTER ROLE "${held.executorRole}" NOLOGIN`);
    await reconcileMigrationExecutor(db, {
      expectedHolder: held.holderId,
      retiredRoles: [retired, held.executorRole],
      receiptSha256: "a".repeat(64),
    });
    await withMigrationExecutorLock(db, async () => undefined);
    process.stdout.write(
      JSON.stringify({
        profiles: results,
        profileCount: results.length,
        negativeAcl: true,
        migrationRecoveryAudit: true,
        syntheticOnly: true,
      }) + "\n",
    );
  } finally {
    await Promise.all(peers.map((p) => p.$disconnect()));
    await db.$disconnect();
  }
}
void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
