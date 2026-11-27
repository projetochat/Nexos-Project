import { randomUUID } from "node:crypto";
/** Explicit release-operator operation after stopping the old executor and reconciling
 * its Prisma history/catalog/checksums. Never invoked by runtime, age or startup. */
export async function reconcileMigrationExecutor(
  database,
  { expectedHolder, retiredRoles, receiptSha256 },
) {
  if (
    !expectedHolder ||
    !Array.isArray(retiredRoles) ||
    !retiredRoles.length ||
    !retiredRoles.every((role) => /^trixus_[a-z0-9_]+$/.test(role)) ||
    !/^[a-f0-9]{64}$/.test(receiptSha256)
  )
    throw Error("MIGRATION_RETIREMENT_PROOF_REQUIRED");
  return database.$transaction(async (tx) => {
    const rows = await tx.$queryRawUnsafe(
      "SELECT * FROM public.release_execution_guard WHERE id='single-release' FOR UPDATE",
    );
    const old = rows[0];
    if (!old || old.holderId !== expectedHolder) throw Error("MIGRATION_RECOVERY_HOLDER_MISMATCH");
    if (!old.executorRole || !retiredRoles.includes(old.executorRole))
      throw Error("MIGRATION_EXECUTOR_CREDENTIAL_PROOF_REQUIRED");
    for (const role of retiredRoles) {
      const [credential] = await tx.$queryRawUnsafe(
        "SELECT rolcanlogin FROM pg_roles WHERE rolname=$1",
        role,
      );
      const [active] = await tx.$queryRawUnsafe(
        "SELECT count(*) n FROM pg_stat_activity WHERE usename=$1",
        role,
      );
      if (!credential || credential.rolcanlogin || active.n !== 0n)
        throw Error("MIGRATION_OLD_EXECUTOR_NOT_RETIRED");
    }
    const [operator] = await tx.$queryRawUnsafe("SELECT session_user AS role");
    const [last] = await tx.$queryRawUnsafe(
      "SELECT coalesce(max(epoch),0)+1 AS epoch FROM public.processor_ownership_transitions WHERE lane='release.migrations'",
    );
    await tx.$executeRawUnsafe(
      `INSERT INTO public.processor_ownership_transitions(id,lane,epoch,"operatorRole","receiptSha256","retiredRoles",before,after) VALUES($1,'release.migrations',$2,$3,$4,ARRAY(SELECT jsonb_array_elements_text($5::jsonb)),$6::jsonb,$7::jsonb)`,
      randomUUID(),
      last.epoch,
      operator.role,
      receiptSha256,
      JSON.stringify(retiredRoles),
      JSON.stringify(old),
      JSON.stringify({ state: "RECONCILED", holderId: null }),
    );
    const changed = await tx.$executeRawUnsafe(
      `UPDATE public.release_execution_guard SET state='READY',"holderId"=NULL,"finishedAt"=clock_timestamp() WHERE id='single-release' AND "holderId"=$1`,
      expectedHolder,
    );
    if (changed !== 1) throw Error("MIGRATION_RECOVERY_HOLDER_MISMATCH");
  });
}
