import { chatMessageVisibilityWhere } from "./chat-message-visibility";
import { foldedSearchWhere } from "../common/search-where";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import { conversationVisibilityWhere } from "./conversation-visibility";
export type KanbanStage = { id: string; name: string; color: string };
export function validateKanbanStages(value: unknown): KanbanStage[] {
  if (!Array.isArray(value) || value.length > 20)
    throw new BadRequestException("Informe até 20 etapas.");
  const ids = new Set<string>();
  return value.map((row) => {
    if (
      !row ||
      typeof row !== "object" ||
      Object.keys(row).some((k) => !["id", "name", "color"].includes(k)) ||
      typeof row.id !== "string" ||
      !/^[-a-zA-Z0-9]{1,64}$/.test(row.id) ||
      ids.has(row.id) ||
      typeof row.name !== "string" ||
      !row.name.trim() ||
      row.name.trim().length > 80 ||
      typeof row.color !== "string" ||
      !/^#[0-9a-f]{6}$/i.test(row.color)
    )
      throw new BadRequestException("Etapa inválida ou repetida.");
    ids.add(row.id);
    return { id: row.id, name: row.name.trim(), color: row.color };
  });
}
type Board = { revision: number; stages: KanbanStage[] };
@Injectable()
export class ChatKanbanService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(PlanEntitlementService) private readonly entitlements: PlanEntitlementService,
  ) {}
  private async context(current: AuthenticatedUser) {
    if (
      !current.tenantId ||
      !current.membershipId ||
      current.portalAccessId ||
      (current.surface && current.surface !== "tenant")
    )
      throw new ForbiddenException();
    await this.entitlements.assertFeature(current.tenantId, "chat");
  }
  private async board(tx: Pick<Prisma.TransactionClient, "$queryRaw">, c: AuthenticatedUser) {
    const [row] = await tx.$queryRaw<Board[]>(
      Prisma.sql`SELECT revision,stages FROM trixus_chat_workspace.boards WHERE tenant_id=${c.tenantId}`,
    );
    return (
      row ?? { revision: 0, stages: [{ id: "qualificar", name: "Qualificar", color: "#64748b" }] }
    );
  }
  async list(
    c: AuthenticatedUser,
    filter: { status?: string; search?: string; after?: string; tagId?: string },
  ) {
    await this.context(c);
    if (!c.permissions?.some((p) => p === "kanban.access" || p === "kanban.configure"))
      throw new ForbiddenException();
    return this.db.$transaction(
      async (tx) => {
        const board = await this.board(tx, c);
        const where: Prisma.ConversationWhereInput = {
          AND: [
            chatMessageVisibilityWhere(),
            conversationVisibilityWhere(c),
            {
              tenantId: c.tenantId,
              archivedAt: null,
              ...(filter.tagId
                ? { contact: { tags: { some: { tagId: filter.tagId, tenantId: c.tenantId } } } }
                : {}),
              ...(filter.status === "open"
                ? { status: { not: "FECHADA" } }
                : filter.status === "closed"
                  ? { status: "FECHADA" }
                  : {}),
              ...(filter.search
                ? {
                    OR: [
                      { protocol: { contains: filter.search, mode: "insensitive" } },
                      { contact: { name: { contains: filter.search, mode: "insensitive" } } },
                    ],
                  }
                : {}),
            },
          ],
        };
        const searchedWhere = await foldedSearchWhere(
          tx,
          "Conversation",
          { tenantId: c.tenantId },
          where,
        );
        const rows = await tx.conversation.findMany({
          where: searchedWhere,
          select: {
            id: true,
            protocol: true,
            status: true,
            lastMessageAt: true,
            contact: { select: { name: true } },
          },
          orderBy: [{ lastMessageAt: "desc" }, { id: "asc" }],
          take: 100,
          ...(filter.after
            ? { cursor: { tenantId_id: { tenantId: c.tenantId, id: filter.after } }, skip: 1 }
            : {}),
        });
        const assignments = rows.length
          ? await tx.$queryRaw<Array<{ conversation_id: string; stage_id: string | null }>>(
              Prisma.sql`SELECT conversation_id,stage_id FROM trixus_chat_workspace.cards WHERE tenant_id=${c.tenantId} AND conversation_id IN(${Prisma.join(rows.map((r) => r.id))})`,
            )
          : [];
        const stages = new Set(board.stages.map((s) => s.id));
        return {
          ...board,
          tags: await tx.tag.findMany({
            where: { tenantId: c.tenantId, archivedAt: null, active: true },
            select: { id: true, name: true },
            orderBy: { name: "asc" },
          }),
          items: rows.map((r) => ({
            ...r,
            stageId: stages.has(assignments.find((a) => a.conversation_id === r.id)?.stage_id ?? "")
              ? assignments.find((a) => a.conversation_id === r.id)!.stage_id
              : null,
          })),
          next: rows.length === 100 ? rows.at(-1)!.id : null,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  private async lock(
    tx: Prisma.TransactionClient,
    c: AuthenticatedUser,
    expectedRevision: number,
    configure = false,
  ) {
    if (
      !Number.isInteger(expectedRevision) ||
      expectedRevision < 0 ||
      expectedRevision >= 2147483646
    )
      throw new BadRequestException("Versão inválida.");
    const actors = await tx.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`SELECT m.id FROM tenant_memberships m JOIN users u ON u.id=m."userId" JOIN roles r ON r.id=m."roleId" AND r."tenantId"=m."tenantId" WHERE m."tenantId"=${c.tenantId} AND m.id=${c.membershipId} AND m."userId"=${c.userId} AND m.status='ACTIVE' AND u.status='ACTIVE' AND r.active=true AND (r.key='tenant_admin' OR EXISTS(SELECT 1 FROM role_permissions rp WHERE rp."roleId"=r.id AND (rp."permissionId"=${configure ? "kanban.configure" : "kanban.access"} OR (${!configure} AND rp."permissionId"='kanban.configure')))) FOR UPDATE OF m FOR SHARE OF u,r`,
    );
    if (!actors.length) throw new ForbiddenException("Vínculo indisponível.");
    await tx.$queryRaw(
      Prisma.sql`SELECT true AS locked FROM pg_advisory_xact_lock(hashtextextended(${"kanban:" + c.tenantId},0))`,
    );
    const board = await this.board(tx, c);
    if (board.revision !== expectedRevision)
      throw new ConflictException("O Kanban foi alterado. Atualize e tente novamente.");
    return board;
  }
  async configure(c: AuthenticatedUser, input: { revision: number; stages: unknown }) {
    await this.context(c);
    if (!c.permissions?.includes("kanban.configure")) throw new ForbiddenException();
    const stages = validateKanbanStages(input.stages);
    if (!stages.some((s) => s.id === "qualificar"))
      throw new BadRequestException("A etapa inicial deve ser mantida.");
    return this.db.$transaction(async (tx) => {
      const board = await this.lock(tx, c, input.revision, true);
      await tx.$executeRaw(
        Prisma.sql`INSERT INTO trixus_chat_workspace.boards(tenant_id,revision,stages)VALUES(${c.tenantId},${board.revision + 1},${JSON.stringify(stages)}::jsonb) ON CONFLICT(tenant_id)DO UPDATE SET revision=EXCLUDED.revision,stages=EXCLUDED.stages,updated_at=CURRENT_TIMESTAMP`,
      );
      await tx.$executeRaw(
        Prisma.sql`UPDATE trixus_chat_workspace.cards SET stage_id=NULL,updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${c.tenantId} AND stage_id IS NOT NULL ${stages.length ? Prisma.sql`AND stage_id NOT IN(${Prisma.join(stages.map((s) => s.id))})` : Prisma.empty}`,
      );
      return { revision: board.revision + 1, stages };
    });
  }
  async move(
    c: AuthenticatedUser,
    input: { revision: number; conversationId: string; stageId: string | null },
  ) {
    await this.context(c);
    return this.db.$transaction(async (tx) => {
      const board = await this.lock(tx, c, input.revision);
      if (input.stageId !== null && !board.stages.some((s) => s.id === input.stageId))
        throw new BadRequestException("Etapa não encontrada.");
      const row = await tx.conversation.findFirst({
        where: {
          AND: [
            conversationVisibilityWhere(c),
            { tenantId: c.tenantId, id: input.conversationId, archivedAt: null },
          ],
        },
        select: { id: true },
      });
      if (!row) throw new NotFoundException("Conversa indisponível.");
      await tx.$executeRaw(
        Prisma.sql`INSERT INTO trixus_chat_workspace.cards(tenant_id,conversation_id,stage_id)VALUES(${c.tenantId},${row.id},${input.stageId}) ON CONFLICT(tenant_id,conversation_id)DO UPDATE SET stage_id=EXCLUDED.stage_id,updated_at=CURRENT_TIMESTAMP`,
      );
      await tx.$executeRaw(
        Prisma.sql`INSERT INTO trixus_chat_workspace.boards(tenant_id,revision,stages)VALUES(${c.tenantId},${board.revision + 1},${JSON.stringify(board.stages)}::jsonb) ON CONFLICT(tenant_id)DO UPDATE SET revision=EXCLUDED.revision,updated_at=CURRENT_TIMESTAMP`,
      );
      return { moved: true, revision: board.revision + 1 };
    });
  }
}
