import { randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "../generated/prisma";
/** Privileged explicit release operation; never called by an HTTP controller or runtime owner. */
export async function provisionProcessor(
  db: PrismaClient,
  input: {
    lane: string;
    ownerId: string;
    epoch: bigint;
    sqlRole: string;
    versions: string[];
    retiredRoles: string[];
    retirementReceipt: string;
    freshInstall?: boolean;
  },
) {
  if (
    !/^[a-z][a-z0-9.-]{1,100}$/.test(input.lane) ||
    !input.ownerId ||
    input.epoch < 1n ||
    !input.versions.length ||
    !/^trixus_processor_owner_[a-z0-9_]+$/.test(input.sqlRole)
  )
    throw Error("PROCESSOR_PROVISION_INVALID");
  return db.$transaction(async (tx) => {
    await tx.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${"processor-provision:" + input.lane},0))::text`,
    );
    const rows = await tx.$queryRaw<
      Array<{ epoch: bigint; holderId: string | null; state: string; sqlRole: string }>
    >(Prisma.sql`SELECT * FROM processor_ownership WHERE lane=${input.lane} FOR UPDATE`);
    const old = rows[0];
    if (old && input.epoch !== old.epoch + 1n) throw Error("PROCESSOR_EPOCH_MUST_ADVANCE_ONCE");
    if (!/^[a-f0-9]{64}$/.test(input.retirementReceipt))
      throw Error("PROCESSOR_RETIREMENT_PROOF_REQUIRED");
    if (input.freshInstall) {
      const [tenants] = await tx.$queryRaw<Array<{ count: bigint }>>(
        Prisma.sql`SELECT count(*) FROM tenants`,
      );
      if (old || tenants.count !== 0n || input.retiredRoles.length)
        throw Error("PROCESSOR_FRESH_INSTALL_NOT_EMPTY");
    } else {
      if (
        !input.retiredRoles.length ||
        (old?.holderId && !input.retiredRoles.includes(old.sqlRole))
      )
        throw Error("PROCESSOR_RETIREMENT_PROOF_REQUIRED");
      for (const retired of input.retiredRoles) {
        const [role] = await tx.$queryRaw<Array<{ rolcanlogin: boolean }>>(
          Prisma.sql`SELECT rolcanlogin FROM pg_roles WHERE rolname=${retired}`,
        );
        const [activity] = await tx.$queryRaw<Array<{ count: bigint }>>(
          Prisma.sql`SELECT count(*) FROM pg_stat_activity WHERE usename=${retired}`,
        );
        if (!role || role.rolcanlogin || activity.count !== 0n)
          throw Error("PROCESSOR_OLD_CREDENTIAL_STILL_ACTIVE");
      }
    }
    const [operator] = await tx.$queryRaw<Array<{ role: string }>>(
      Prisma.sql`SELECT session_user AS role`,
    );
    await tx.$executeRaw(
      Prisma.sql`INSERT INTO processor_ownership_transitions(id,lane,epoch,"operatorRole","receiptSha256","retiredRoles",before,after) VALUES(${randomUUID()},${input.lane},${input.epoch},${operator.role},${input.retirementReceipt},ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(input.retiredRoles)}::jsonb)),${JSON.stringify(old ? { ...old, epoch: String(old.epoch) } : null)}::jsonb,${JSON.stringify({ ...input, epoch: String(input.epoch) })}::jsonb)`,
    );

    await tx.$executeRaw(
      Prisma.sql`INSERT INTO processor_ownership(lane,"ownerId",epoch,"sqlRole","compatibleVersions",state) VALUES(${input.lane},${input.ownerId},${input.epoch},${input.sqlRole},ARRAY[${Prisma.join(input.versions)}]::text[],'READY') ON CONFLICT(lane) DO UPDATE SET "ownerId"=EXCLUDED."ownerId",epoch=EXCLUDED.epoch,"sqlRole"=EXCLUDED."sqlRole","compatibleVersions"=EXCLUDED."compatibleVersions",state='READY',"holderId"=NULL,"runningVersion"=NULL,"leaseUntil"=NULL,"updatedAt"=clock_timestamp()`,
    );
  });
}
