import { BadRequestException, ForbiddenException } from "@nestjs/common";
import type { PrismaService } from "../prisma/prisma.service";
import type { Prisma } from "../generated/prisma";
import type { AuthenticatedUser } from "../auth/auth.types";
import {
  readChatContactFilterCatalog,
  parseContactListFilters,
  authorizedContactPredicate,
} from "../crm/chat-contact-filter-catalog.participant";
export { parseContactListFilters } from "../crm/chat-contact-filter-catalog.participant";
type CatalogDatabase = Parameters<typeof readChatContactFilterCatalog>[0];

export async function authorizedContactListPredicate(
  db: CatalogDatabase,
  current: AuthenticatedUser,
  entries: Array<[string, unknown]>,
): Promise<Prisma.ConversationWhereInput> {
  return { contact: await authorizedContactPredicate(db, current, entries) };
}
/** History is served by Tasks: only catalog reads, never Chat's visual-settings SQL table. */
export async function historyContactFiltersWhere(
  db: Pick<
    PrismaService,
    "contactCustomField" | "customerBranch" | "customerDepartment" | "contactProfile" | "tag"
  >,
  current: AuthenticatedUser,
  serialized?: string,
) {
  const entries = parseContactListFilters(serialized);
  if (!entries.length) return {};
  if (
    !current.tenantId ||
    current.portalAccessId ||
    current.impersonationSessionId ||
    (current.surface && current.surface !== "tenant")
  )
    throw new ForbiddenException("Esta sessão não pode acessar os filtros do histórico.");
  if (!(current.permissions ?? []).includes("history.read"))
    throw new ForbiddenException("Seu perfil não permite consultar o histórico.");
  return authorizedContactListPredicate(db, current, entries);
}
