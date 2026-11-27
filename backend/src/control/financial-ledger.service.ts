import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { randomUUID, createHash } from "node:crypto";
import type { InvoiceStatus, Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import { resolveRootTenantRegistry } from "../auth/root-tenant-registry";
import type { AuthenticatedUser } from "../auth/auth.types";
import {
  FinancialCatalogDto,
  FinancialEntryDto,
  FinancialAttachmentDto,
} from "./financial-ledger.dto";
import { financialTotal, financialFile } from "./financial-ledger.rules";
@Injectable()
export class FinancialLedgerService {
  constructor(
    private readonly db: PrismaService,
    private readonly config: ConfigService,
  ) {}
  private async owner(current: AuthenticatedUser) {
    const root = await resolveRootTenantRegistry(this.config, this.db);
    if (!root.tenantId || root.tenantId !== current.tenantId)
      throw new ForbiddenException("Recurso exclusivo da raiz.");
    return root.tenantId;
  }
  async catalogs(current: AuthenticatedUser) {
    return this.db.financialCatalog.findMany({
      where: { ownerTenantId: await this.owner(current), active: true },
      orderBy: { name: "asc" },
    });
  }
  async createCatalog(dto: FinancialCatalogDto, current: AuthenticatedUser) {
    const ownerTenantId = await this.owner(current),
      name = dto.name.trim();
    if (!name) throw new BadRequestException("Informe o nome.");
    return this.db.financialCatalog.upsert({
      where: { ownerTenantId_kind_name: { ownerTenantId, kind: dto.kind, name } },
      create: {
        ownerTenantId,
        kind: dto.kind,
        name,
        nature: dto.kind === "CATEGORY" ? dto.nature : null,
      },
      update: {},
    });
  }
  async updateCatalog(id: string, dto: FinancialCatalogDto, current: AuthenticatedUser) {
    const ownerTenantId = await this.owner(current);
    const name = dto.name.trim();
    if (!name) throw new BadRequestException("Informe o nome.");
    try {
      const result = await this.db.financialCatalog.updateMany({
        where: { id, ownerTenantId, kind: dto.kind, active: true },
        data: { name, nature: dto.kind === "CATEGORY" ? (dto.nature ?? null) : null },
      });
      if (!result.count) throw new NotFoundException("Cadastro não encontrado.");
      return this.db.financialCatalog.findFirstOrThrow({ where: { id, ownerTenantId } });
    } catch (error) {
      if ((error as { code?: string }).code === "P2002")
        throw new ConflictException("Já existe um cadastro com esse nome.");
      throw error;
    }
  }
  async customers(current: AuthenticatedUser) {
    return this.db.customer.findMany({
      where: { tenantId: await this.owner(current), archivedAt: null },
      select: { id: true, name: true, isCustomer: true, isSupplier: true },
      orderBy: { name: "asc" },
    });
  }
  async list(current: AuthenticatedUser, page = 1) {
    const ownerTenantId = await this.owner(current);
    return this.db.financialEntry.findMany({
      where: { ownerTenantId },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: 100,
      skip: (page - 1) * 100,
    });
  }
  async detail(id: string, current: AuthenticatedUser) {
    const row = await this.db.financialEntry.findFirst({
      where: { id, ownerTenantId: await this.owner(current) },
      include: {
        history: { orderBy: { createdAt: "desc" } },
        attachments: {
          select: {
            id: true,
            originalName: true,
            mimeType: true,
            sizeBytes: true,
            createdAt: true,
          },
        },
      },
    });
    if (!row) throw new NotFoundException("Lançamento não encontrado.");
    const actors = await this.db.tenantMembership.findMany({
      where: {
        tenantId: row.ownerTenantId,
        userId: { in: [...new Set(row.history.map((event) => event.actorUserId))] },
      },
      select: { userId: true, presentationName: true },
    });
    const names = new Map(actors.map((actor) => [actor.userId, actor.presentationName]));
    const chronological = [...row.history].sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
    );
    const created = chronological.find((event) => event.action === "CREATED");
    const updated = chronological.filter((event) => event.action === "UPDATED").at(-1);
    return {
      ...row,
      audit: {
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        createdBy: created ? (names.get(created.actorUserId) ?? null) : null,
        updatedBy: updated ? (names.get(updated.actorUserId) ?? null) : null,
      },
      history: row.history.map((event) => ({
        ...event,
        actorName: names.get(event.actorUserId) ?? null,
      })),
    };
  }
  async save(id: string | null, dto: FinancialEntryDto, current: AuthenticatedUser) {
    const documentNumber = dto.documentNumber?.trim();
    if (!documentNumber || documentNumber.length > 100)
      throw new BadRequestException("Informe o Nº do Documento (até 100 caracteres).");
    const ownerTenantId = await this.owner(current),
      totalCents = financialTotal(dto);
    const issuedAt = new Date(dto.issuedAt),
      dueAt = new Date(dto.dueAt);
    if (
      !Number.isFinite(+issuedAt) ||
      !Number.isFinite(+dueAt) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(dto.issuedAt) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(dto.dueAt) ||
      issuedAt.toISOString().slice(0, 10) !== dto.issuedAt ||
      dueAt.toISOString().slice(0, 10) !== dto.dueAt
    )
      throw new BadRequestException("Datas inválidas.");
    const requestFingerprint = createHash("sha256")
      .update(
        JSON.stringify([
          documentNumber,
          dto.nature,
          dto.customerId,
          dto.categoryId,
          dto.costCenterId,
          dto.paymentMethodId,
          dto.subscriptionId ?? null,
          issuedAt.toISOString(),
          dueAt.toISOString(),
          dto.competence,
          dto.recurring,
          dto.subtotalCents,
          dto.discountCents,
          dto.interestCents,
          dto.fineCents,
          dto.status,
          dto.notes?.trim() || null,
        ]),
      )
      .digest("hex");
    return this.db.$transaction(async (tx) => {
      // Serialize ledger changes per owner, including idempotence and catalog/customer validation.
      await tx.$queryRaw`SELECT id FROM tenants WHERE id = ${ownerTenantId} FOR UPDATE`;
      if (!id) {
        const prior = await tx.financialEntry.findUnique({
          where: { ownerTenantId_requestId: { ownerTenantId, requestId: dto.requestId } },
        });
        if (prior) {
          if (prior.requestFingerprint !== requestFingerprint)
            throw new ConflictException(
              "O pedido já foi salvo com outros dados. Reabra a consulta.",
            );
          return prior;
        }
      }
      const old = id ? await tx.financialEntry.findFirst({ where: { id, ownerTenantId } }) : null;
      if (id && !old) throw new NotFoundException("Lançamento não encontrado.");
      if (old && (dto.revision !== old.revision || old.status === "VOID"))
        throw new ConflictException("Lançamento alterado ou encerrado. Reabra a consulta.");
      const customer = await tx.customer.findFirst({
        where: { id: dto.customerId, tenantId: ownerTenantId, archivedAt: null },
        select: { id: true, name: true, isCustomer: true, isSupplier: true },
      });
      if (!customer)
        throw new BadRequestException("Selecione um cliente/fornecedor válido desta empresa.");
      const refs = await tx.financialCatalog.findMany({
        where: {
          ownerTenantId,
          active: true,
          id: { in: [dto.categoryId, dto.costCenterId, dto.paymentMethodId] },
        },
      });
      const cat = refs.find(
        (x) =>
          x.id === dto.categoryId &&
          x.kind === "CATEGORY" &&
          (!x.nature || x.nature === dto.nature),
      );
      const center = refs.find((x) => x.id === dto.costCenterId && x.kind === "COST_CENTER"),
        method = refs.find((x) => x.id === dto.paymentMethodId && x.kind === "PAYMENT_METHOD");
      if (!cat || !center || !method)
        throw new BadRequestException("Confira categoria, centro de custo e forma de pagamento.");
      const effectiveSubscriptionId = dto.subscriptionId ?? old?.subscriptionId;
      if (effectiveSubscriptionId) {
        const sub = await tx.tenantSubscription.findUnique({
          where: { id: effectiveSubscriptionId },
          select: { customerId: true },
        });
        if (!sub || sub.customerId !== customer.id || dto.nature !== "RECEIPT")
          throw new BadRequestException("Assinatura incompatível com o cliente.");
      }
      const data = {
        documentNumber,
        nature: dto.nature,
        customerId: customer.id,
        customerNameSnapshot: customer.name,
        categoryId: cat.id,
        categorySnapshot: cat.name,
        costCenterId: center.id,
        costCenterSnapshot: center.name,
        paymentMethodId: method.id,
        paymentMethodSnapshot: method.name,
        subscriptionId: dto.subscriptionId ?? old?.subscriptionId ?? null,
        issuedAt,
        dueAt,
        competence: dto.competence,
        recurring: dto.recurring,
        subtotalCents: dto.subtotalCents,
        discountCents: dto.discountCents,
        interestCents: dto.interestCents,
        fineCents: dto.fineCents,
        totalCents,
        status: dto.status,
        notes: dto.notes?.trim() || null,
      };
      const row = old
        ? await tx.financialEntry.update({
            where: { id: old.id },
            data: { ...data, revision: { increment: 1 } },
          })
        : await tx.financialEntry.create({
            data: {
              ...data,
              ownerTenantId,
              requestId: dto.requestId,
              requestFingerprint,
              number: `LAN-${randomUUID().toUpperCase()}`,
            },
          });
      await tx.financialEntryHistory.create({
        data: {
          ownerTenantId,
          entryId: row.id,
          actorUserId: current.userId,
          action: old ? "UPDATED" : "CREATED",
          snapshot: JSON.parse(JSON.stringify({ before: old, after: row })),
        },
      });
      return row;
    });
  }
  async saveInvoice(id: string, dto: FinancialEntryDto, current: AuthenticatedUser) {
    const ownerTenantId = await this.owner(current);
    const totalCents = financialTotal(dto);
    const documentNumber = dto.documentNumber.trim();
    if (!documentNumber || documentNumber.length > 100)
      throw new BadRequestException("Informe o Nº Doc.");
    for (const value of [dto.issuedAt, dto.dueAt]) {
      const date = new Date(value);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        !Number.isFinite(+date) ||
        date.toISOString().slice(0, 10) !== value
      )
        throw new BadRequestException("Datas inválidas.");
    }
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tenants WHERE id = ${ownerTenantId} FOR UPDATE`;
      const old = await tx.invoice.findUnique({ where: { id } });
      if (!old) throw new NotFoundException("Fatura não encontrada.");
      const before = (old.financialDetails ?? {}) as Record<string, Prisma.JsonValue> & {
        revision?: number;
      };
      if ((dto.revision ?? 1) !== (before.revision ?? 1))
        throw new ConflictException("Fatura alterada. Reabra a consulta.");
      if (dto.subscriptionId && dto.subscriptionId !== old.subscriptionId)
        throw new BadRequestException("O vínculo técnico da assinatura deve ser preservado.");
      const customer = await tx.customer.findFirst({
        where: { id: dto.customerId, tenantId: ownerTenantId, archivedAt: null },
        select: { id: true, name: true },
      });
      const refs = await tx.financialCatalog.findMany({
        where: {
          ownerTenantId,
          active: true,
          id: { in: [dto.categoryId, dto.costCenterId, dto.paymentMethodId] },
        },
      });
      const category = refs.find(
        (x) =>
          x.id === dto.categoryId &&
          x.kind === "CATEGORY" &&
          (!x.nature || x.nature === dto.nature),
      );
      const center = refs.find((x) => x.id === dto.costCenterId && x.kind === "COST_CENTER");
      const method = refs.find((x) => x.id === dto.paymentMethodId && x.kind === "PAYMENT_METHOD");
      if (!customer || !category || !center || !method)
        throw new BadRequestException(
          "Confira cliente, natureza, centro de custo e forma de pagamento.",
        );
      if (old.paidCents > totalCents && dto.status !== "PAID")
        throw new BadRequestException("O valor líquido não pode ser menor que o valor já pago.");
      const details = {
        documentNumber,
        nature: dto.nature,
        customerId: customer.id,
        customerNameSnapshot: customer.name,
        categoryId: category.id,
        categorySnapshot: category.name,
        costCenterId: center.id,
        costCenterSnapshot: center.name,
        paymentMethodId: method.id,
        paymentMethodSnapshot: method.name,
        issuedAt: dto.issuedAt,
        competence: dto.competence,
        recurring: dto.recurring,
        interestCents: dto.interestCents,
        fineCents: dto.fineCents,
        revision: (before.revision ?? 1) + 1,
      };
      const updated = await tx.invoice.update({
        where: { id },
        data: {
          financialDetails: details,
          subtotalCents: dto.subtotalCents,
          discountCents: dto.discountCents,
          totalCents,
          status: dto.status as InvoiceStatus,
          dueAt: new Date(dto.dueAt),
          notes: dto.notes?.trim() || null,
          released: dto.status === "RELEASED",
          releasedAt: dto.status === "RELEASED" ? (old.releasedAt ?? new Date()) : null,
          paidCents: dto.status === "PAID" ? totalCents : old.paidCents,
          paidAt: dto.status === "PAID" ? (old.paidAt ?? new Date()) : old.paidAt,
        },
      });
      await tx.invoiceFinancialHistory.create({
        data: {
          ownerTenantId,
          invoiceId: id,
          actorUserId: current.userId,
          action: "UPDATED",
          snapshot: JSON.parse(JSON.stringify({ before: old, after: updated })),
        },
      });
      // Financial edits never rewrite the subscription's operational state or contracted plan.
      return updated;
    });
  }
  async attachInvoice(id: string, dto: FinancialAttachmentDto, current: AuthenticatedUser) {
    const ownerTenantId = await this.owner(current),
      file = financialFile(dto);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${id} FOR UPDATE`;
      if (!(await tx.invoice.findUnique({ where: { id }, select: { id: true } })))
        throw new NotFoundException();
      const where = {
        ownerTenantId,
        invoiceId: id,
        checksum: file.checksum,
        originalName: file.name,
      };
      const existing = await tx.invoiceFinancialAttachment.findFirst({
        where,
        select: { id: true, originalName: true, mimeType: true, sizeBytes: true },
      });
      if (existing) return existing;
      if (
        (await tx.invoiceFinancialAttachment.count({ where: { ownerTenantId, invoiceId: id } })) >=
        10
      )
        throw new BadRequestException("Máximo de 10 anexos.");
      const attachment = await tx.invoiceFinancialAttachment.create({
        data: {
          ...where,
          mimeType: dto.mimeType,
          sizeBytes: file.bytes.length,
          content: file.bytes,
        },
        select: { id: true, originalName: true, mimeType: true, sizeBytes: true },
      });
      await tx.invoiceFinancialHistory.create({
        data: {
          ownerTenantId,
          invoiceId: id,
          actorUserId: current.userId,
          action: "ATTACHMENT_ADDED",
          snapshot: { attachmentId: attachment.id, name: attachment.originalName },
        },
      });
      return attachment;
    });
  }
  async remove(id: string, current: AuthenticatedUser) {
    const ownerTenantId = await this.owner(current);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tenants WHERE id = ${ownerTenantId} FOR UPDATE`;
      const old = await tx.financialEntry.findFirst({ where: { id, ownerTenantId } });
      if (!old) throw new NotFoundException();
      if (old.status === "PAID" || old.status === "RELEASED")
        throw new ConflictException("Não é permitido excluir um lançamento baixado ou liberado.");
      // Preserve financial history through logical cancellation, never erase an issued entry.
      const row = await tx.financialEntry.update({
        where: { id },
        data: { status: "VOID", revision: { increment: 1 } },
      });
      await tx.financialEntryHistory.create({
        data: {
          ownerTenantId,
          entryId: id,
          actorUserId: current.userId,
          action: "CANCELLED",
          snapshot: JSON.parse(JSON.stringify({ before: old, after: row })),
        },
      });
      return { id, cancelled: true };
    });
  }
  async attach(id: string, dto: FinancialAttachmentDto, current: AuthenticatedUser) {
    const ownerTenantId = await this.owner(current),
      file = financialFile(dto);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM financial_entries WHERE id = ${id} AND "ownerTenantId" = ${ownerTenantId} FOR UPDATE`;
      const row = await tx.financialEntry.findFirst({ where: { id, ownerTenantId } });
      if (!row) throw new NotFoundException();
      const existing = await tx.financialAttachment.findUnique({
        where: {
          ownerTenantId_entryId_checksum_originalName: {
            ownerTenantId,
            entryId: id,
            checksum: file.checksum,
            originalName: file.name,
          },
        },
        select: { id: true, originalName: true, mimeType: true, sizeBytes: true },
      });
      if (existing) return existing;
      if ((await tx.financialAttachment.count({ where: { entryId: id, ownerTenantId } })) >= 10)
        throw new BadRequestException("Máximo de 10 anexos.");
      const attachment = await tx.financialAttachment.create({
        data: {
          ownerTenantId,
          entryId: id,
          originalName: file.name,
          mimeType: dto.mimeType,
          sizeBytes: file.bytes.length,
          checksum: file.checksum,
          content: file.bytes,
        },
        select: { id: true, originalName: true, sizeBytes: true, mimeType: true },
      });
      await tx.financialEntryHistory.create({
        data: {
          ownerTenantId,
          entryId: id,
          actorUserId: current.userId,
          action: "ATTACHMENT_ADDED",
          snapshot: {
            attachmentId: attachment.id,
            name: attachment.originalName,
            checksum: file.checksum,
          },
        },
      });
      return attachment;
    });
  }
  async attachment(id: string, fileId: string, current: AuthenticatedUser) {
    const row = await this.db.financialAttachment.findFirst({
      where: { id: fileId, entryId: id, ownerTenantId: await this.owner(current) },
    });
    if (!row) throw new NotFoundException();
    return row;
  }
}
