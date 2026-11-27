import { nextProductRegistrationNumber } from "../common/registration-sequence";
import { commercialModuleKey } from "./commercial-module";
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { Prisma } from "../generated/prisma";
import type { AuthenticatedUser } from "../auth/auth.types";
import { SaveCatalogProductDto } from "./product-catalog.dto";

export function normalizeCatalogProduct(dto: SaveCatalogProductDto) {
  const name = dto.name.trim();
  const description = dto.description.trim();
  if (!name || !description) throw new BadRequestException("Informe nome e descrição do produto.");
  if (
    commercialModuleKey(dto.moduleKey) !== "chat" &&
    dto.items.some((item) => item.kind === "CONNECTIONS" && !item.id)
  )
    throw new BadRequestException("Usuário + Instância está disponível somente para Chat.");
  const names = new Set<string>();
  const ids = new Set<string>();
  const items = dto.items.map((item, position) => {
    const itemName = item.name.trim();
    const key = itemName.normalize("NFKC").toLocaleLowerCase("pt-BR");
    if (!key || names.has(key) || (item.id && ids.has(item.id))) {
      throw new BadRequestException(
        "Os itens do produto devem ter nomes e identificadores distintos.",
      );
    }
    names.add(key);
    if (item.id) ids.add(item.id);
    return { ...item, name: itemName, position };
  });
  return {
    name,
    description,
    icon: dto.icon,
    status: dto.status,
    moduleKey: commercialModuleKey(dto.moduleKey),
    items,
  };
}

@Injectable()
export class ProductCatalogService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  list() {
    return this.prisma.catalogProduct.findMany({
      where: { archivedAt: null },
      orderBy: { name: "asc" },
      include: { items: { where: { archivedAt: null }, orderBy: { position: "asc" } } },
    });
  }

  async save(id: string | null, dto: SaveCatalogProductDto, actor: AuthenticatedUser) {
    const { items, ...data } = normalizeCatalogProduct(dto);
    return this.prisma.$transaction(async (tx) => {
      if (id) {
        await tx.$queryRaw(
          Prisma.sql`SELECT id FROM "catalog_products" WHERE id = ${id} FOR UPDATE`,
        );
        const existing = await tx.catalogProduct.findFirst({
          where: { id, archivedAt: null },
          include: { items: true },
        });
        if (!existing) throw new NotFoundException("Produto não encontrado.");
        if (dto.revision !== existing.revision)
          throw new ConflictException("O produto foi alterado. Atualize a tela antes de salvar.");
        for (const item of items) {
          const previous = existing.items.find((row) => row.id === item.id);
          if (item.id && (!previous || previous.archivedAt))
            throw new BadRequestException("Item não pertence a este produto.");
          if (previous && previous.kind !== item.kind)
            throw new BadRequestException(
              "O tipo de um item existente não pode ser alterado. Cadastre um novo item.",
            );
        }
        await tx.catalogProductItem.updateMany({
          where: {
            productId: id,
            id: { notIn: items.flatMap((item) => (item.id ? [item.id] : [])) },
            archivedAt: null,
          },
          data: { archivedAt: new Date() },
        });
        for (const item of items) {
          const { id: itemId, ...itemData } = item;
          if (itemId) await tx.catalogProductItem.update({ where: { id: itemId }, data: itemData });
          else await tx.catalogProductItem.create({ data: { ...itemData, productId: id } });
        }
        await tx.catalogProduct.update({
          where: { id },
          data: { ...data, revision: { increment: 1 } },
        });
      } else {
        if (items.some((item) => item.id))
          throw new BadRequestException(
            "Novos produtos não podem reutilizar identificadores de itens.",
          );
        const registrationNumber = await nextProductRegistrationNumber(tx);
        const created = await tx.catalogProduct.create({
          data: { ...data, ...{ registrationNumber }, items: { create: items } },
        });
        id = created.id;
      }
      await tx.platformAuditLog.create({
        data: {
          actorUserId: actor.userId,
          actorPlatformRole: actor.platformRole,
          action: "product.saved",
          targetType: "product",
          targetId: id,
        },
      });
      return tx.catalogProduct.findUniqueOrThrow({
        where: { id: id! },
        include: { items: { where: { archivedAt: null }, orderBy: { position: "asc" } } },
      });
    });
  }

  async archive(id: string, actor: AuthenticatedUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`SELECT id FROM "catalog_products" WHERE id = ${id} FOR UPDATE`);
      const existing = await tx.catalogProduct.findFirst({ where: { id, archivedAt: null } });
      if (!existing) throw new NotFoundException("Produto não encontrado.");
      await tx.catalogProduct.update({
        where: { id },
        data: { archivedAt: new Date(), status: "INACTIVE", revision: { increment: 1 } },
      });
      await tx.platformAuditLog.create({
        data: {
          actorUserId: actor.userId,
          actorPlatformRole: actor.platformRole,
          action: "product.archived",
          targetType: "product",
          targetId: id,
        },
      });
      return { id, archived: true };
    });
  }
}
