import { ConflictException } from "@nestjs/common";
import { Prisma } from "../generated/prisma";
import { controlPolicyEnabled, readControlPolicy } from "./control-policy";

/** Shares the same tenant lock as policy migration; legacy contracts cannot regain authority. */
export async function assertLegacyControlAuthority(
  tx: Prisma.TransactionClient,
  tenantId: string | null,
) {
  if (!tenantId) return;
  if (!controlPolicyEnabled() && typeof tx.platformSetting?.findMany !== "function") return;
  await tx.$queryRaw(Prisma.sql`SELECT id FROM tenants WHERE id=${tenantId} FOR UPDATE`);
  if (await readControlPolicy(tx, tenantId))
    throw new ConflictException({
      code: "TENANT_MANAGED_BY_CONTROL",
      message:
        "Esta tenant é administrada pelo Controle de Tenants. O contrato legado não pode alterar seu acesso ou ciclo de vida.",
    });
}
