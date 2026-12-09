import { randomUUID, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
const guardError = (code) => Object.assign(new Error(code), { code });
const ddl = readFileSync(
  new URL(
    "../prisma/migrations/20261105012000_release_execution_guard/migration.sql",
    import.meta.url,
  ),
  "utf8",
);
if (
  createHash("sha256").update(ddl).digest("hex") !==
  "6ac2a3fbbe885591457d59df1a60dc0626198b41e7711f02ddf24a93defd2fb5"
)
  throw guardError("MIGRATION_GUARD_BOOTSTRAP_CHECKSUM_MISMATCH");
const identityDdl = readFileSync(
  new URL(
    "../prisma/migrations/20261105014000_release_executor_identity/migration.sql",
    import.meta.url,
  ),
  "utf8",
);
if (
  createHash("sha256").update(identityDdl).digest("hex") !==
  "8b0641549749205aee74885afffb503f06b8d4af67a3ef83fa8de8a261fdec84"
)
  throw guardError("MIGRATION_GUARD_BOOTSTRAP_CHECKSUM_MISMATCH");
const controlSchema = "trixus_release_control";
const controlTable = `${controlSchema}.release_execution_guard`;
const controlBootstrapDdl = [
  `CREATE SCHEMA IF NOT EXISTS ${controlSchema}`,
  `REVOKE ALL ON SCHEMA ${controlSchema} FROM PUBLIC`,
  ddl.replace(
    "CREATE TABLE IF NOT EXISTS release_execution_guard",
    `CREATE TABLE IF NOT EXISTS ${controlTable}`,
  ),
];
const controlIdentityDdl = identityDdl.replace(
  "ALTER TABLE public.release_execution_guard",
  `ALTER TABLE ${controlTable}`,
);
async function acquire(database, table, holder) {
  return database.$queryRawUnsafe(
    `INSERT INTO ${table}(id,"holderId",state,"startedAt","executorRole") VALUES('single-release',$1,'RUNNING',clock_timestamp(),session_user) ON CONFLICT(id) DO UPDATE SET "holderId"=EXCLUDED."holderId","executorRole"=EXCLUDED."executorRole",state='RUNNING',"startedAt"=clock_timestamp(),"finishedAt"=NULL WHERE ${table}."holderId" IS NULL AND ${table}.state IN ('READY','DONE','FAILED') RETURNING id`,
    holder,
  );
}
async function relationExists(database, relation) {
  const [row] = await database.$queryRawUnsafe(
    "SELECT to_regclass($1)::text AS relation",
    relation,
  );
  return Boolean(row?.relation);
}
async function assertRelationIdle(database, relation) {
  const rows = await database.$queryRawUnsafe(
    `SELECT id FROM ${relation} WHERE "holderId" IS NOT NULL`,
  );
  if (rows.length) throw guardError("MIGRATION_EXECUTOR_BUSY_OR_RECONCILIATION_REQUIRED");
}
/** Non-expiring admission record covers the whole pipeline, including connection loss.
 * Crash recovery is deliberately manual; a time deadline never grants another executor. */
export async function withMigrationExecutorLock(database, work) {
  for (const statement of controlBootstrapDdl) {
    await database.$executeRawUnsafe(statement);
  }
  await database.$executeRawUnsafe(controlIdentityDdl);
  const hasLegacyGuard = await relationExists(database, "public.release_execution_guard");
  if (hasLegacyGuard) {
    await database.$executeRawUnsafe(identityDdl);
    await database.$executeRawUnsafe("REVOKE ALL ON public.release_execution_guard FROM PUBLIC");
  }
  const holder = randomUUID();
  // On databases with the historical public guard, claim it first for compatibility
  // with it, then claim the private control-schema guard. Commit both atomically so
  // old and new runners cannot observe a half-acquired admission record.
  await database.$transaction(async (tx) => {
    if (
      hasLegacyGuard &&
      !(await acquire(tx, "public.release_execution_guard", holder)).length
    ) throw guardError("MIGRATION_EXECUTOR_BUSY_OR_RECONCILIATION_REQUIRED");
    if (!(await acquire(tx, controlTable, holder)).length)
      throw guardError("MIGRATION_EXECUTOR_BUSY_OR_RECONCILIATION_REQUIRED");
  });
  // A rejected task may have committed through another connection. Keep admission
  // held until an operator reconciles that outcome and retires the old executor.
  const result = await work();
  if (process.exitCode) throw guardError("MIGRATION_EXECUTOR_UNCONFIRMED_FAILURE");
  const controlReleased = await database.$executeRawUnsafe(
    `UPDATE ${controlTable} SET state='DONE',"holderId"=NULL,"finishedAt"=clock_timestamp() WHERE id='single-release' AND "holderId"=$1`,
    holder,
  );
  if (controlReleased !== 1) throw guardError("MIGRATION_EXECUTOR_GUARD_LOST");
  if (hasLegacyGuard) {
    const legacyReleased = await database.$executeRawUnsafe(
      `UPDATE public.release_execution_guard SET state='DONE',"holderId"=NULL,"finishedAt"=clock_timestamp() WHERE id='single-release' AND "holderId"=$1`,
      holder,
    );
    if (legacyReleased !== 1) throw guardError("MIGRATION_EXECUTOR_GUARD_LOST");
  }
  return result;
}
export async function assertMigrationExecutorIdle(database) {
  const hasControlGuard = await relationExists(database, controlTable);
  const hasLegacyGuard = await relationExists(database, "public.release_execution_guard");
  if (hasControlGuard) await assertRelationIdle(database, controlTable);
  if (hasLegacyGuard) await assertRelationIdle(database, "public.release_execution_guard");
}
