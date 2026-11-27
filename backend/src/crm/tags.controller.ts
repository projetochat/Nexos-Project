import { DirectoryTagsService } from "./directory-tags.service";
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
import { RequireAnyPermission, RequirePermissions } from "../auth/permissions.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";
import { PrismaService } from "../prisma/prisma.service";
import { normalizeRegistrationText } from "../common/registration-case";
import { RealtimePublisher } from "../realtime/realtime.publisher";
import { Prisma } from "../generated/prisma";
import {
  ConfirmDeletionDto,
  type DeletionImpactPreview,
  deletionSnapshot,
} from "../common/deletion-impact";
import { CreateTagDto } from "./dto/create-tag.dto";
import { UpdateTagDto } from "./dto/update-tag.dto";

@Controller()
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class TagsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(RealtimePublisher) private readonly realtime: RealtimePublisher,
  ) {}
  private get directoryCatalog() {
    return new DirectoryTagsService(this.prisma, this.realtime);
  }

  @Get("tags")
  @RequireAnyPermission("chat.tags.read", "contacts.update")
  async list(
    @CurrentUser() current: AuthenticatedUser,
    @Query("scope") scope?: "catalog" | "active",
  ) {
    return this.directoryCatalog.list(current, scope);
  }

  @Post("tags")
  @RequirePermissions("chat.tags.create")
  async create(@Body() dto: CreateTagDto, @CurrentUser() current: AuthenticatedUser) {
    return this.directoryCatalog.create(dto, current);
  }

  @Patch("tags/:id")
  @RequirePermissions("chat.tags.update")
  async update(
    @Param("id") id: string,
    @Body() dto: UpdateTagDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.directoryCatalog.update(id, dto, current);
  }

  @Delete("tags/:id")
  @RequirePermissions("chat.tags.delete")
  async archive(
    @Param("id") id: string,
    @Body() dto: ConfirmDeletionDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.directoryCatalog.archive(id, dto, current);
  }

  @Get("tags/:id/deletion-preview")
  @RequirePermissions("chat.tags.delete")
  deletionPreview(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.directoryCatalog.deletionPreview(id, current);
  }

  private async buildDeletionPreview(
    id: string,
    tenantId: string,
    db: Pick<Prisma.TransactionClient, "tag" | "contactTag" | "campaign"> = this.prisma,
  ): Promise<DeletionImpactPreview> {
    const tag = await db.tag.findFirst({ where: { id, tenantId, archivedAt: null } });
    if (!tag) throw new NotFoundException("Etiqueta não encontrada.");
    const [contactLinks, campaigns] = await Promise.all([
      db.contactTag.findMany({
        where: { tenantId, tagId: id },
        orderBy: { createdAt: "asc" },
        select: { contactId: true, contact: { select: { name: true, phone: true } } },
      }),
      db.campaign.findMany({
        where: { tenantId, audienceTagIds: { has: id } },
        orderBy: { createdAt: "asc" },
        select: { id: true, name: true, status: true, updatedAt: true },
      }),
    ]);
    const snapshotToken = deletionSnapshot({
      id: tag.id,
      updatedAt: tag.updatedAt,
      contacts: contactLinks.map((item) => item.contactId),
      campaigns: campaigns.map((item) => [item.id, item.updatedAt]),
    });
    return {
      snapshotToken,
      title: "Excluir Etiqueta?",
      prompt: `Deseja realmente excluir a etiqueta "${tag.name}"?`,
      record: { name: tag.name, identifiers: [] },
      dependencies: [
        {
          id: "contacts",
          label: "Contatos vinculados",
          count: contactLinks.length,
          operation: "unlink",
          operationLabel: "A etiqueta será removida; os contatos serão preservados.",
          items: contactLinks.slice(0, 10).map((item) => ({
            id: item.contactId,
            label: item.contact.name,
            description: item.contact.phone,
          })),
          hasMore: contactLinks.length > 10,
        },
      ],
      consequences: [
        {
          id: "tag",
          text: "Ao excluir esta etiqueta, o vínculo com todos os contatos será removido. Os contatos não serão excluídos.",
          irreversible: true,
        },
      ],
      confirmation: { level: "standard", confirmLabel: "Excluir" },
    };
  }

  @Post("contacts/:id/tags/:tagId")
  @RequirePermissions("contacts.update")
  async assign(
    @Param("id") contactId: string,
    @Param("tagId") tagId: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.directoryCatalog.assign(contactId, tagId, current);
  }

  @Delete("contacts/:id/tags/:tagId")
  @RequirePermissions("contacts.update")
  async remove(
    @Param("id") contactId: string,
    @Param("tagId") tagId: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.directoryCatalog.remove(contactId, tagId, current);
  }

  private async findTagOrThrow(id: string, tenantId: string, requireActive = false) {
    const tag = await this.prisma.tag.findFirst({
      where: { id, tenantId, archivedAt: null, ...(requireActive ? { active: true } : {}) },
    });
    if (!tag) throw new NotFoundException("Etiqueta não encontrada.");
    return tag;
  }

  private async assertTagNameAvailable(name: string, tenantId: string, ignoreId?: string) {
    const cleanName = clean(name);
    const duplicate = await this.prisma.tag.findFirst({
      where: {
        tenantId,
        archivedAt: null,
        normalizedName: normalizeName(cleanName),
        ...(ignoreId ? { id: { not: ignoreId } } : {}),
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new ConflictException({
        code: "TAG_ALREADY_EXISTS",
        message: `Etiqueta "${cleanName}" já existente.`,
      });
    }
  }

  private async findContactOrThrow(id: string, tenantId: string) {
    const contact = await this.prisma.contact.findFirst({
      where: { id, tenantId, archivedAt: null },
      select: { id: true },
    });
    if (!contact) throw new NotFoundException("Contato não encontrado.");
    return contact;
  }

  private async contactWithTags(id: string, tenantId: string) {
    const contact = await this.prisma.contact.findFirst({
      where: { id, tenantId, archivedAt: null },
      include: { tags: { include: { tag: true }, where: { tag: { archivedAt: null } } } },
    });
    if (!contact) throw new NotFoundException("Contato não encontrado.");
    return contact;
  }
}

function clean(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

function cleanOptional(value: string | undefined) {
  return value === undefined ? undefined : clean(value) || null;
}

function normalizeName(value: string) {
  const normalized = clean(value).toLowerCase();
  if (!normalized) throw new BadRequestException("Nome de etiqueta inválido.");
  return normalized;
}

function serializeTag(tag: {
  id: string;
  name: string;
  description: string | null;
  color: string;
  active: boolean;
  notifyOnNewConversation: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}) {
  return {
    id: tag.id,
    nome: tag.name,
    descricao: tag.description,
    cor: tag.color,
    active: tag.active,
    notifyOnNewConversation: tag.notifyOnNewConversation,
    createdAt: tag.createdAt,
    updatedAt: tag.updatedAt,
  };
}

function handleUniqueTag(error: unknown, name?: string): never {
  if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
    const cleanName = name ? clean(name) : "informada";
    throw new ConflictException({
      code: "TAG_ALREADY_EXISTS",
      message: `Etiqueta "${cleanName}" já existente.`,
    });
  }
  throw error;
}
