import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import { Prisma } from "../generated/prisma";
import type { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedUser } from "../auth/auth.types";
export type TenantMenuLayout = {
  groups: { id: string; title: string; items: string[] }[];
  hidden: string[];
};
const fail = () => new BadRequestException("Configuração de menu inválida.");
function onlyKeys(value: Record<string, unknown>, keys: string[]) {
  return Object.keys(value).every((key) => keys.includes(key));
}
function validId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 512 &&
    /^\/[a-zA-Z0-9_/$?=&-]+$/.test(value) &&
    !value.includes("//")
  );
}
export function validateTenantMenu(value: unknown): TenantMenuLayout | null {
  if (value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw fail();
  const input = value as Record<string, unknown>;
  if (
    !onlyKeys(input, ["groups", "hidden"]) ||
    !Array.isArray(input.groups) ||
    input.groups.length > 40 ||
    !Array.isArray(input.hidden) ||
    input.hidden.length > 300 ||
    !input.hidden.every(validId)
  )
    throw fail();
  const ids = new Set<string>(),
    titles = new Set<string>();
  let total = 0;
  const groups = input.groups.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw fail();
    const g = item as Record<string, unknown>;
    if (
      !onlyKeys(g, ["id", "title", "items"]) ||
      typeof g.id !== "string" ||
      !g.id ||
      g.id.length > 150 ||
      ids.has(g.id) ||
      typeof g.title !== "string" ||
      !g.title.trim() ||
      g.title.length > 60 ||
      Array.from(g.title).some((character) => character.charCodeAt(0) <= 31) ||
      !Array.isArray(g.items) ||
      g.items.length > 300 ||
      !g.items.every(validId)
    )
      throw fail();
    const title = g.title.trim(),
      folded = title.toLocaleLowerCase();
    if (titles.has(folded)) throw fail();
    ids.add(g.id);
    titles.add(folded);
    total += g.items.length;
    if (total > 500) throw fail();
    return { id: g.id, title, items: [...new Set(g.items as string[])] };
  });
  return { groups, hidden: [...new Set(input.hidden as string[])] };
}
function internal(current: AuthenticatedUser) {
  if (current.surface !== "tenant" || !current.tenantId || current.roleKey === "customer_portal")
    throw new ForbiddenException(
      "Configuração disponível somente para usuários internos da empresa.",
    );
}
export async function readTenantMenu(db: PrismaService, current: AuthenticatedUser) {
  internal(current);
  const rows = await db.$queryRaw<Array<{ revision: number; configuration: unknown }>>(
    Prisma.sql`SELECT "revision","configuration" FROM "tenant_menu_configurations" WHERE "tenantId"=${current.tenantId}`,
  );
  return {
    revision: rows[0]?.revision ?? 0,
    configuration: rows[0] ? validateTenantMenu(rows[0].configuration) : null,
    canConfigure:
      current.permissions?.some((permission) => permission === "settings.manage") === true,
  };
}
export async function saveTenantMenu(
  db: PrismaService,
  current: AuthenticatedUser,
  expectedRevision: number,
  value: unknown,
) {
  internal(current);
  if (!current.permissions?.some((permission) => permission === "settings.manage"))
    throw new ForbiddenException("Seu perfil não pode configurar o menu.");
  if (current.impersonationSessionId)
    throw new ForbiddenException("O menu não pode ser alterado durante uma impersonação.");
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw fail();
  const configuration = validateTenantMenu(value);
  return db.$transaction(async (tx) => {
    await tx.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${"tenant-menu:" + current.tenantId},0))::text`,
    );
    const before = await tx.$queryRaw<Array<{ revision: number }>>(
      Prisma.sql`SELECT "revision" FROM "tenant_menu_configurations" WHERE "tenantId"=${current.tenantId} FOR UPDATE`,
    );
    if ((before[0]?.revision ?? 0) !== expectedRevision)
      throw new ConflictException(
        "O menu foi alterado por outra pessoa. Reabra a configuração antes de salvar.",
      );
    const rows = await tx.$queryRaw<Array<{ revision: number }>>(
      Prisma.sql`INSERT INTO "tenant_menu_configurations" ("tenantId","revision","configuration","updatedAt") VALUES (${current.tenantId},1,${JSON.stringify(configuration)}::jsonb,NOW()) ON CONFLICT ("tenantId") DO UPDATE SET "revision"="tenant_menu_configurations"."revision"+1,"configuration"=EXCLUDED."configuration","updatedAt"=NOW() RETURNING "revision"`,
    );
    return { revision: rows[0].revision, configuration, canConfigure: true };
  });
}
