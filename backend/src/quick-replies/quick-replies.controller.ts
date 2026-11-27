import { foldedSearchWhere } from "../common/search-where";
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import type { AuthenticatedUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RequirePermissions } from "../auth/permissions.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";
import { Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import {
  ConfirmDeletionDto,
  type DeletionImpactPreview,
  deletionSnapshot,
} from "../common/deletion-impact";
import { CreateQuickReplyDto } from "./dto/create-quick-reply.dto";
import { ListQuickRepliesQueryDto } from "./dto/list-quick-replies-query.dto";
import { UpdateQuickReplyDto } from "./dto/update-quick-reply.dto";
import { QuickReplyMessageDto } from "./dto/quick-reply-message.dto";
import {
  resolveMessageType,
  validatePolicy,
} from "../messaging/media/messaging-media-storage.service";

@Controller("quick-replies")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class QuickRepliesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @RequirePermissions("chat.quick_replies.read")
  async list(@Query() query: ListQuickRepliesQueryDto, @CurrentUser() current: AuthenticatedUser) {
    const where = await this.visibleWhere(current, query);
    const replies = await this.prisma.quickReply.findMany({
      where,
      orderBy: [{ shortcut: "asc" }, { title: "asc" }],
      include: quickReplyInclude,
    });
    return replies.map(serializeQuickReply);
  }

  @Post()
  @RequirePermissions("chat.quick_replies.create")
  async create(@Body() dto: CreateQuickReplyDto, @CurrentUser() current: AuthenticatedUser) {
    const messages = normalizeMessages(dto.messages);
    const departmentId = await this.resolveDepartmentId(dto.departmentId ?? null, current);
    const normalizedShortcut = normalizeShortcut(dto.shortcut);
    await this.ensureShortcutAvailable(current.tenantId, departmentId, normalizedShortcut);
    const archived = await this.prisma.quickReply.findFirst({
      where: {
        tenantId: current.tenantId,
        departmentId,
        normalizedShortcut,
        archivedAt: { not: null },
      },
      select: { id: true },
    });
    const data = {
      title: clean(dto.title),
      shortcut: normalizeShortcutDisplay(dto.shortcut),
      normalizedShortcut,
      content: dto.content.trim(),
      attachmentFileName: dto.attachmentFileName ?? null,
      attachmentMimeType: dto.attachmentMimeType ?? null,
      attachmentSize: dto.attachmentSize ?? null,
      attachmentDataUrl: dto.attachmentDataUrl ?? null,
      closeOnSend: dto.closeOnSend ?? false,
      active: dto.active ?? true,
      departmentId,
    };
    try {
      const reply = archived
        ? await this.prisma.quickReply.update({
            where: { tenantId_id: { tenantId: current.tenantId, id: archived.id } },
            data: { ...data, messages: messages ?? Prisma.JsonNull, archivedAt: null },
            include: quickReplyInclude,
          })
        : await this.prisma.quickReply.create({
            data: {
              tenantId: current.tenantId,
              ...data,
              messages,
              createdByMembershipId: current.membershipId,
            },
            include: quickReplyInclude,
          });
      return serializeQuickReply(reply);
    } catch (error) {
      handleUniqueShortcut(error);
    }
  }

  @Patch(":id")
  @RequirePermissions("chat.quick_replies.update")
  async update(
    @Param("id") id: string,
    @Body() dto: UpdateQuickReplyDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    const existing = await this.findOrThrow(id, current.tenantId);
    const messages = normalizeMessages(dto.messages);
    const departmentId =
      dto.departmentId === undefined
        ? undefined
        : await this.resolveDepartmentId(dto.departmentId ?? null, current);
    const nextDepartmentId = departmentId === undefined ? existing.departmentId : departmentId;
    const normalizedShortcut = dto.shortcut
      ? normalizeShortcut(dto.shortcut)
      : existing.normalizedShortcut;
    await this.ensureShortcutAvailable(
      current.tenantId,
      nextDepartmentId,
      normalizedShortcut,
      existing.id,
    );
    try {
      const reply = await this.prisma.quickReply.update({
        where: { tenantId_id: { tenantId: current.tenantId, id: existing.id } },
        data: {
          title: dto.title ? clean(dto.title) : undefined,
          shortcut: dto.shortcut ? normalizeShortcutDisplay(dto.shortcut) : undefined,
          normalizedShortcut: dto.shortcut ? normalizedShortcut : undefined,
          content: dto.content?.trim(),
          messages,
          attachmentFileName: dto.attachmentFileName,
          attachmentMimeType: dto.attachmentMimeType,
          attachmentSize: dto.attachmentSize,
          attachmentDataUrl: dto.attachmentDataUrl,
          closeOnSend: dto.closeOnSend,
          active: dto.active,
          departmentId,
        },
        include: quickReplyInclude,
      });
      return serializeQuickReply(reply);
    } catch (error) {
      handleUniqueShortcut(error);
    }
  }

  @Delete(":id")
  @RequirePermissions("chat.quick_replies.delete")
  async archive(
    @Param("id") id: string,
    @Body() dto: ConfirmDeletionDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM "quick_replies" WHERE id = ${id} AND "tenantId" = ${current.tenantId} FOR UPDATE`,
      );
      const impact = await this.buildDeletionPreview(id, current.tenantId, tx);
      if (impact.snapshotToken !== dto.snapshotToken) {
        return {
          status: "changed" as const,
          impact,
          message: "A mensagem rápida mudou. Revise os dados antes de excluir.",
        };
      }
      await tx.quickReply.delete({
        where: { tenantId_id: { tenantId: current.tenantId, id } },
      });
      return { status: "deleted" as const };
    });
  }

  @Get(":id/deletion-preview")
  @RequirePermissions("chat.quick_replies.delete")
  deletionPreview(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.buildDeletionPreview(id, current.tenantId);
  }

  private async buildDeletionPreview(
    id: string,
    tenantId: string,
    db: Pick<Prisma.TransactionClient, "quickReply"> = this.prisma,
  ): Promise<DeletionImpactPreview> {
    const reply = await db.quickReply.findFirst({
      where: { id, tenantId, archivedAt: null },
      select: {
        id: true,
        title: true,
        shortcut: true,
        updatedAt: true,
        attachmentFileName: true,
      },
    });
    if (!reply) throw new NotFoundException("Mensagem rápida não encontrada.");
    return {
      snapshotToken: deletionSnapshot(reply),
      title: "Excluir Mensagem Rápida?",
      prompt: "Esta mensagem rápida não possui vínculos estruturais com outros registros.",
      record: {
        name: reply.title,
        identifiers: [
          { label: "Atalho", value: `/${reply.shortcut.replace(/^\//, "")}` },
          ...(reply.attachmentFileName
            ? [{ label: "Anexo", value: reply.attachmentFileName }]
            : []),
        ],
      },
      dependencies: [],
      consequences: [
        {
          id: "shortcut",
          text: "O conteúdo e o anexo serão excluídos; o atalho ficará disponível para reutilização.",
          irreversible: true,
        },
      ],
      confirmation: { level: "standard", confirmLabel: "Confirmar" },
    };
  }

  private async visibleWhere(
    current: AuthenticatedUser,
    query: ListQuickRepliesQueryDto,
  ): Promise<Prisma.QuickReplyWhereInput> {
    const status = query.status ?? "active";
    const q = query.q?.trim();
    const where: Prisma.QuickReplyWhereInput = await foldedSearchWhere(
      this.prisma,
      "QuickReply",
      { tenantId: current.tenantId },
      {
        tenantId: current.tenantId,
        ...(status === "active"
          ? {
              archivedAt: null,
              ...(query.scope === "catalog" ? {} : { active: true }),
            }
          : {}),
        ...(status === "archived" ? { archivedAt: { not: null } } : {}),
        ...(q
          ? {
              OR: [
                { title: { contains: q, mode: "insensitive" } },
                { shortcut: { contains: q, mode: "insensitive" } },
                { content: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
    );
    return where;
  }

  private async resolveDepartmentId(departmentId: string | null, current: AuthenticatedUser) {
    if (!departmentId) return null;
    const department = await this.prisma.department.findFirst({
      where: { id: departmentId, tenantId: current.tenantId, active: true },
    });
    if (!department) throw new BadRequestException("Departamento inexistente para este tenant.");
    return departmentId;
  }

  private async findOrThrow(id: string, tenantId: string) {
    const reply = await this.prisma.quickReply.findFirst({
      where: { id, tenantId, archivedAt: null },
    });
    if (!reply) throw new NotFoundException("Resposta rápida não encontrada.");
    return reply;
  }

  private async ensureShortcutAvailable(
    tenantId: string,
    _departmentId: string | null,
    normalizedShortcut: string,
    excludeId?: string,
  ) {
    const duplicate = await this.prisma.quickReply.findFirst({
      where: {
        tenantId,
        normalizedShortcut,
        archivedAt: null,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new ConflictException({
        code: "QUICK_REPLY_SHORTCUT_ALREADY_EXISTS",
        message: "Já existe uma resposta rápida com este atalho neste escopo.",
      });
    }
  }
}

const quickReplyInclude = {
  department: { select: { id: true, name: true, color: true } },
} satisfies Prisma.QuickReplyInclude;

type QuickReplyWithRelations = Prisma.QuickReplyGetPayload<{ include: typeof quickReplyInclude }>;

function serializeQuickReply(reply: QuickReplyWithRelations) {
  return {
    id: reply.id,
    tenantId: reply.tenantId,
    title: reply.title,
    atalho: reply.shortcut,
    shortcut: reply.shortcut,
    texto: reply.content,
    content: reply.content,
    messages: reply.messages,
    attachmentFileName: reply.attachmentFileName,
    attachmentMimeType: reply.attachmentMimeType,
    attachmentSize: reply.attachmentSize,
    attachmentDataUrl: reply.attachmentDataUrl,
    departmentId: reply.departmentId,
    department: reply.department
      ? { id: reply.department.id, nome: reply.department.name, cor: reply.department.color }
      : null,
    archivedAt: reply.archivedAt,
    createdAt: reply.createdAt,
    updatedAt: reply.updatedAt,
    close_on_send: reply.closeOnSend,
    closeOnSend: reply.closeOnSend,
    active: reply.active,
  };
}

function clean(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

export function normalizeMessages(messages?: QuickReplyMessageDto[]) {
  if (messages === undefined) return undefined;
  if (!Array.isArray(messages) || messages.length < 1) {
    throw new BadRequestException("Cadastre ao menos uma mensagem.");
  }
  if (messages.length > 10) {
    throw new BadRequestException("Número máximo de mensagens atingido");
  }
  if (messages.some((message) => !message.text.trim() && !message.attachment)) {
    throw new BadRequestException("Cada mensagem precisa de texto ou arquivo.");
  }
  for (const message of messages) {
    const attachment = message.attachment;
    if (!attachment) continue;
    const [metadata, encoded] = attachment.dataUrl.split(",");
    const size = Buffer.from(encoded ?? "", "base64").byteLength;
    if (
      metadata !== `data:${attachment.mimeType};base64` ||
      size !== attachment.size ||
      size > 10 * 1024 * 1024
    ) {
      throw new BadRequestException("Os dados do arquivo são inválidos ou excedem 10 MB.");
    }
    validatePolicy(resolveMessageType(attachment.mimeType, ""), attachment.mimeType, size);
  }
  if (
    messages.reduce((total, message) => total + (message.attachment?.dataUrl.length ?? 0), 0) >
    40 * 1024 * 1024
  ) {
    throw new BadRequestException("Os anexos da sequência excedem o limite de 30 MB.");
  }
  return messages.map((message) => ({
    text: message.text.trim(),
    attachment: message.attachment ? { ...message.attachment } : null,
  }));
}

function normalizeShortcut(value: string) {
  const shortcut = clean(value).toLocaleLowerCase("pt-BR");
  if (!/^[\p{L}\p{N}-]+$/u.test(shortcut)) {
    throw new BadRequestException("O atalho deve conter somente letras, números e hífen.");
  }
  return shortcut;
}

function normalizeShortcutDisplay(value: string) {
  return `/${normalizeShortcut(value)}`;
}

function handleUniqueShortcut(error: unknown): never {
  if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
    throw new ConflictException({
      code: "QUICK_REPLY_SHORTCUT_ALREADY_EXISTS",
      message: "Já existe uma resposta rápida com este atalho neste escopo.",
    });
  }
  throw error;
}
