import "reflect-metadata";
import assert from "node:assert/strict";
import { PrismaClient } from "../src/generated/prisma";
import { reconcileMigrationExecutor } from "./reconcile-migration-executor.mjs";
async function main() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  const db = new PrismaClient();
  try {
    const [marker] = await db.$queryRaw<
      Array<{ marker: string }>
    >`SELECT current_setting('trixus.architecture_disposable',true) marker`;
    assert.equal(marker.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    const [held] = await db.$queryRawUnsafe<Array<{ holderId: string | null }>>(
      "SELECT * FROM release_execution_guard WHERE id='single-release'",
    );
    assert.ok(held.holderId);
    const roles = await db.$queryRawUnsafe<Array<{ rolname: string }>>(
      "SELECT rolname FROM pg_roles WHERE rolname ~ '^trixus_release_proof_[a-f0-9]+$'",
    );
    assert.ok(roles.length);
    for (const { rolname } of roles) await db.$executeRawUnsafe(`ALTER ROLE "${rolname}" NOLOGIN`);
    await reconcileMigrationExecutor(db, {
      expectedHolder: held.holderId,
      retiredRoles: roles.map((r) => r.rolname),
      receiptSha256: "c".repeat(64),
    });
    console.log(JSON.stringify({ ownedFailedFixtureRecovered: true, retiredRoles: roles.length }));
  } finally {
    await db.$disconnect();
  }
}
void main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
