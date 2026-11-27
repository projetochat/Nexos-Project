import { removeCampaignAudienceTag } from "../campaigns/tag-reference.participant";
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import type { AuthenticatedUser } from "../auth/auth.types";

import { PrismaService } from "../prisma/prisma.service";
import { normalizeRegistrationText } from "../common/registration-case";

import { Prisma } from "../generated/prisma";
import {
  ConfirmDeletionDto,
  type DeletionImpactPreview,
  deletionSnapshot,
} from "../common/deletion-impact";
import { CreateTagDto } from "./dto/create-tag.dto";
import { UpdateTagDto } from "./dto/update-tag.dto";
import type { DirectoryEventsPort } from "../directory/directory-ports";

export class DirectoryTagsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: DirectoryEventsPort,
  ) {}

  async list(current: AuthenticatedUser, scope?: "catalog" | "active") {
    const tags = await this.prisma.tag.findMany({
      where: {
        tenantId: current.tenantId,
        archivedAt: null,
        ...(scope === "catalog" ? {} : { active: true }),
      },
      orderBy: [{ name: "asc" }],
    });
    return tags.map(serializeTag);
  }

  async create(dto: CreateTagDto, current: AuthenticatedUser) {
    const name = await normalizeRegistrationText(this.prisma, current.tenantId, "tags", dto.name);
    await this.assertTagNameAvailable(name, current.tenantId);
    const archived = await this.prisma.tag.findFirst({
      where: {
        tenantId: current.tenantId,
        archivedAt: { not: null },
        normalizedName: normalizeName(name),
      },
    });
    if (archived) {
      const tag = await this.prisma.tag.update({
        where: { tenantId_id: { tenantId: current.tenantId, id: archived.id } },
        data: {
          name,
          normalizedName: normalizeName(name),
          description: cleanOptional(dto.description),
          color: dto.color ?? archived.color,
          active: dto.active ?? true,
          notifyOnNewConversation: dto.notifyOnNewConversation ?? false,
          archivedAt: null,
        },
      });
      return serializeTag(tag);
    }
    try {
      const tag = await this.prisma.tag.create({
        data: {
          tenantId: current.tenantId,
          name,
          normalizedName: normalizeName(name),
          description: cleanOptional(dto.description),
          color: dto.color ?? "#3B82F6",
          active: dto.active ?? true,
          notifyOnNewConversation: dto.notifyOnNewConversation ?? false,
        },
      });
      return serializeTag(tag);
    } catch (error) {
      handleUniqueTag(error, name);
    }
  }

  async update(id: string, dto: UpdateTagDto, current: AuthenticatedUser) {
    await this.findTagOrThrow(id, current.tenantId);
    const name = dto.name
      ? await normalizeRegistrationText(this.prisma, current.tenantId, "tags", dto.name)
      : undefined;
    if (name) await this.assertTagNameAvailable(name, current.tenantId, id);
    try {
      const tag = await this.prisma.tag.update({
        where: { tenantId_id: { tenantId: current.tenantId, id } },
        data: {
          name,
          normalizedName: name ? normalizeName(name) : undefined,
          description: dto.description === undefined ? undefined : cleanOptional(dto.description),
          color: dto.color,
          active: dto.active,
          notifyOnNewConversation: dto.notifyOnNewConversation,
        },
      });
      return serializeTag(tag);
    } catch (error) {
      handleUniqueTag(error, name);
    }
  }

  async archive(id: string, dto: ConfirmDeletionDto, current: AuthenticatedUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM "tags" WHERE id = ${id} AND "tenantId" = ${current.tenantId} FOR UPDATE`,
      );
      const impact = await this.buildDeletionPreview(id, current.tenantId, tx);
      if (impact.snapshotToken !== dto.snapshotToken) {
        return {
          status: "changed" as const,
          impact,
          message: "Os vínculos da etiqueta mudaram. Revise os dados atualizados.",
        };
      }
      const campaigns = await tx.campaign.findMany({
        where: { tenantId: current.tenantId, audienceTagIds: { has: id } },
        select: { id: true, audienceTagIds: true },
      });
      await tx.contactTag.deleteMany({ where: { tenantId: current.tenantId, tagId: id } });
      for (const campaign of campaigns) {
        await removeCampaignAudienceTag(tx, current.tenantId, campaign, id);
      }
      await tx.tag.delete({ where: { tenantId_id: { tenantId: current.tenantId, id } } });
      return { status: "deleted" as const };
    });
  }

  deletionPreview(id: string, current: AuthenticatedUser) {
    return this.buildDeletionPreview(id, current.tenantId);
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

  async assign(contactId: string, tagId: string, current: AuthenticatedUser) {
    await this.findContactOrThrow(contactId, current.tenantId);
    await this.findTagOrThrow(tagId, current.tenantId, true);
    await this.prisma.contactTag.upsert({
      where: { contactId_tagId: { contactId, tagId } },
      update: {},
      create: { tenantId: current.tenantId, contactId, tagId },
    });
    const contact = await this.contactWithTags(contactId, current.tenantId);
    await this.realtime.publishContactTagsUpdated({
      tenantId: current.tenantId,
      contactId,
      tags: contact.tags.map((item) => serializeTag(item.tag)),
    });
    return contact.tags.map((item) => serializeTag(item.tag));
  }

  async remove(contactId: string, tagId: string, current: AuthenticatedUser) {
    await this.findContactOrThrow(contactId, current.tenantId);
    await this.prisma.contactTag.deleteMany({
      where: { tenantId: current.tenantId, contactId, tagId },
    });
    const contact = await this.contactWithTags(contactId, current.tenantId);
    await this.realtime.publishContactTagsUpdated({
      tenantId: current.tenantId,
      contactId,
      tags: contact.tags.map((item) => serializeTag(item.tag)),
    });
    return contact.tags.map((item) => serializeTag(item.tag));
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
