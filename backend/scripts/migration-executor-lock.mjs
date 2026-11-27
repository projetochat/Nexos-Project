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
/** Non-expiring admission record covers the whole pipeline, including connection loss.
 * Crash recovery is deliberately manual; a time deadline never grants another executor. */
export async function withMigrationExecutorLock(database, work) {
  await database.$executeRawUnsafe(
    ddl.replace(
      "CREATE TABLE IF NOT EXISTS release_execution_guard",
      "CREATE TABLE IF NOT EXISTS public.release_execution_guard",
    ),
  );
  await database.$executeRawUnsafe(identityDdl);
  await database.$executeRawUnsafe("REVOKE ALL ON public.release_execution_guard FROM PUBLIC");
  const holder = randomUUID();
  const rows = await database.$queryRawUnsafe(
    `INSERT INTO public.release_execution_guard(id,"holderId",state,"startedAt","executorRole") VALUES('single-release',$1,'RUNNING',clock_timestamp(),session_user) ON CONFLICT(id) DO UPDATE SET "holderId"=EXCLUDED."holderId","executorRole"=EXCLUDED."executorRole",state='RUNNING',"startedAt"=clock_timestamp(),"finishedAt"=NULL WHERE release_execution_guard."holderId" IS NULL AND release_execution_guard.state IN ('READY','DONE','FAILED') RETURNING id`,
    holder,
  );
  if (!rows.length) throw guardError("MIGRATION_EXECUTOR_BUSY_OR_RECONCILIATION_REQUIRED");
  // A rejected task may have committed through another connection. Keep admission
  // held until an operator reconciles that outcome and retires the old executor.
  const result = await work();
  if (process.exitCode) throw guardError("MIGRATION_EXECUTOR_UNCONFIRMED_FAILURE");
  const released = await database.$executeRawUnsafe(
    `UPDATE public.release_execution_guard SET state='DONE',"holderId"=NULL,"finishedAt"=clock_timestamp() WHERE id='single-release' AND "holderId"=$1`,
    holder,
  );
  if (released !== 1) throw guardError("MIGRATION_EXECUTOR_GUARD_LOST");
  return result;
}
export async function assertMigrationExecutorIdle(database) {
  const [table] = await database.$queryRawUnsafe(
    "SELECT to_regclass('public.release_execution_guard')::text AS relation",
  );
  if (!table?.relation) return;
  const rows = await database.$queryRawUnsafe(
    'SELECT id FROM public.release_execution_guard WHERE "holderId" IS NOT NULL',
  );
  if (rows.length) throw guardError("MIGRATION_EXECUTOR_BUSY_OR_RECONCILIATION_REQUIRED");
}
