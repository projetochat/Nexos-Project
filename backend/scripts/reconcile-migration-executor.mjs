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
    const [legacyRelation] = await tx.$queryRawUnsafe(
      "SELECT to_regclass('public.release_execution_guard')::text AS relation",
    );
    const [controlRelation] = await tx.$queryRawUnsafe(
      "SELECT to_regclass('trixus_release_control.release_execution_guard')::text AS relation",
    );
    const [legacy] = legacyRelation?.relation
      ? await tx.$queryRawUnsafe(
          "SELECT * FROM public.release_execution_guard WHERE id='single-release' FOR UPDATE",
        )
      : [];
    const [control] = controlRelation?.relation
      ? await tx.$queryRawUnsafe(
          "SELECT * FROM trixus_release_control.release_execution_guard WHERE id='single-release' FOR UPDATE",
        )
      : [];
    const guards = [legacy, control].filter(Boolean);
    if (!guards.length || !guards.some((row) => row.holderId === expectedHolder))
      throw Error("MIGRATION_RECOVERY_HOLDER_MISMATCH");
    if (guards.some((row) => row.holderId && row.holderId !== expectedHolder))
      throw Error("MIGRATION_RECOVERY_HOLDER_MISMATCH");
    const old = { legacy: legacy ?? null, control: control ?? null };
    const executorRoles = [...new Set(guards.map((row) => row.executorRole).filter(Boolean))];
    if (!executorRoles.length || executorRoles.some((role) => !retiredRoles.includes(role)))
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
    let changed = 0;
    if (legacy?.holderId === expectedHolder) {
      changed += await tx.$executeRawUnsafe(
        `UPDATE public.release_execution_guard SET state='READY',"holderId"=NULL,"finishedAt"=clock_timestamp() WHERE id='single-release' AND "holderId"=$1`,
        expectedHolder,
      );
    }
    if (control?.holderId === expectedHolder) {
      changed += await tx.$executeRawUnsafe(
        `UPDATE trixus_release_control.release_execution_guard SET state='READY',"holderId"=NULL,"finishedAt"=clock_timestamp() WHERE id='single-release' AND "holderId"=$1`,
        expectedHolder,
      );
    }
    if (changed !== guards.filter((row) => row.holderId === expectedHolder).length)
      throw Error("MIGRATION_RECOVERY_HOLDER_MISMATCH");
  });
}
