import { Prisma } from "../generated/prisma";
import { ROOT_TENANT_REGISTRY_KEY } from "./control-root";
export async function lockControlLifecycle(tx: Prisma.TransactionClient, tenantId: string) {
  await tx.$executeRaw(
    Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${ROOT_TENANT_REGISTRY_KEY}))`,
  );
  await tx.$queryRaw(Prisma.sql`SELECT id FROM tenants WHERE id=${tenantId} FOR UPDATE`);
}
