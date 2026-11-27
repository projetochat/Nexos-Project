import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import {
  buildComposition,
  commercialFingerprint,
  currency,
  calendarDate,
  money,
  normalizeProduct,
  text,
  type CommercialItem,
  type CompositionInput,
  type ProductInput,
} from "./commercial-contracts";

type Tx = Prisma.TransactionClient;
export type CommercialKind = "products" | "plans" | "contracts" | "invoices";
const TABLES = {
  products: "commercial_products",
  plans: "commercial_plans",
  contracts: "commercial_contracts",
  invoices: "commercial_invoices",
} as const;
type Row = Record<string, unknown> & {
  id: string;
  ownerTenantId: string;
  code: string;
  name: string;
  status: string;
  revision: number;
  items: CommercialItem[];
  version: number;
  composition: Prisma.JsonValue;
  currency: string;
  priceCents: number;
  amountCents: number;
  discountCents: number;
  totalCents: number;
  paidCents: number;
  planId: string;
  planVersionId: string;
  customerId: string;
};
export type PlanInput = {
  code: string;
  name: string;
  status: string;
  currency: string;
  priceCents: number;
  composition: CompositionInput;
  expectedRevision?: number;
  reason: string;
};
export type ContractInput = {
  code: string;
  customerId: string;
  planId: string;
  expectedPlanRevision: number;
  amountCents?: number;
  discountCents?: number;
  startsAt: string;
  endsAt?: string | null;
  expectedRevision?: number;
  confirmChange?: boolean;
  reason: string;
};
export type InvoiceInput = {
  contractId: string;
  dueAt: string;
  referenceAt: string;
  idempotencyKey: string;
  reason: string;
};

@Injectable()
export class SubscriptionsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private owner(current: AuthenticatedUser) {
    if (process.env.TRIXUS_COMMERCIAL_SUBSCRIPTIONS_ENABLED !== "true")
      throw new ServiceUnavailableException({ code: "SUBSCRIPTIONS_NOT_ENABLED" });
    if (
      current.surface !== "tenant" ||
      !current.tenantId ||
      !current.membershipId ||
      current.portalAccessId ||
      current.roleKey === "customer_portal"
    )
      throw new ForbiddenException({ code: "SUBSCRIPTIONS_INTERNAL_TENANT_REQUIRED" });
    return current.tenantId;
  }
  private async transaction<T>(work: (tx: Tx) => Promise<T>) {
    try {
      return await this.prisma.$transaction(work, { maxWait: 5000, timeout: 15000 });
    } catch (error) {
      const code = (error as { code?: string; meta?: { code?: string } }).meta?.code;
      if (code === "23505") throw new ConflictException({ code: "DUPLICATE_RECORD" });
      if (code === "23503") throw new BadRequestException("Vínculo comercial inválido.");
      throw error;
    }
  }
  private async row(
    tx: Tx,
    kind: CommercialKind,
    owner: string,
    id: string,
    lock = false,
  ): Promise<Row> {
    const rows = await tx.$queryRaw<Row[]>(
      Prisma.sql`SELECT * FROM ${Prisma.raw(TABLES[kind])} WHERE "ownerTenantId"=${owner} AND id=${id} ${kind === "products" || kind === "plans" ? Prisma.sql`AND "archivedAt" IS NULL` : Prisma.empty} ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}`,
    );
    if (!rows[0]) throw new NotFoundException("Registro comercial não encontrado.");
    return rows[0];
  }
  private revision(row: Row, expected: unknown) {
    if (!Number.isInteger(expected) || expected !== row.revision)
      throw new ConflictException({ code: "COMMERCIAL_REVISION_CONFLICT" });
  }
  private async audit(
    tx: Tx,
    owner: string,
    actor: string,
    action: string,
    id: string,
    previous: unknown,
    next: unknown,
    reason: string,
  ) {
    await tx.$executeRaw(
      Prisma.sql`INSERT INTO commercial_audit_logs (id,"ownerTenantId","actorUserId",action,"entityId",previous,next,reason) VALUES (${randomUUID()},${owner},${actor},${action},${id},${previous === null ? null : JSON.stringify(previous)}::jsonb,${JSON.stringify(next)}::jsonb,${text(reason, 500)})`,
    );
  }
  private async history(
    tx: Tx,
    kind: "contracts" | "invoices",
    row: Row,
    actor: string,
    action: string,
    reason: string,
  ) {
    const table =
      kind === "contracts" ? "commercial_contract_history" : "commercial_invoice_history";
    const key = kind === "contracts" ? '"contractId"' : '"invoiceId"';
    await tx.$executeRaw(
      Prisma.sql`INSERT INTO ${Prisma.raw(table)} (id,"ownerTenantId",${Prisma.raw(key)},number,action,reason,snapshot,"actorUserId") VALUES (${randomUUID()},${row.ownerTenantId},${row.id},${row.revision},${action},${text(reason, 500)},${JSON.stringify(row)}::jsonb,${actor})`,
    );
  }

  async list(
    kind: CommercialKind,
    current: AuthenticatedUser,
    page = 1,
    pageSize = 25,
    filters: { q?: string; status?: string } = {},
  ) {
    const owner = this.owner(current);
    if (
      !Number.isInteger(page) ||
      page < 1 ||
      page > 100000 ||
      !Number.isInteger(pageSize) ||
      pageSize < 1 ||
      pageSize > 100
    )
      throw new BadRequestException("Paginação inválida.");
    const statuses = {
      products: ["ACTIVE", "INACTIVE", "SUSPENDED"],
      plans: ["ACTIVE", "INACTIVE"],
      contracts: ["ACTIVE", "CANCELLED"],
      invoices: ["OPEN", "PAID", "VOID"],
    };
    if (
      (filters.q !== undefined && (typeof filters.q !== "string" || filters.q.length > 150)) ||
      (filters.status !== undefined && !statuses[kind].includes(filters.status))
    )
      throw new BadRequestException("Filtro comercial inválido.");
    const search = filters.q?.trim() ?? "";
    const searchable =
      kind === "invoices"
        ? Prisma.sql`number`
        : kind === "contracts"
          ? Prisma.sql`code`
          : Prisma.sql`concat_ws(' ',code,name)`;
    const where = Prisma.sql`"ownerTenantId"=${owner} ${kind === "products" || kind === "plans" ? Prisma.sql`AND "archivedAt" IS NULL` : Prisma.empty} ${filters.status ? Prisma.sql`AND status=${filters.status}` : Prisma.empty} ${search ? Prisma.sql`AND strpos(lower(${searchable}),lower(${search})) > 0` : Prisma.empty}`;
    const [items, counts] = await Promise.all([
      this.prisma.$queryRaw<Row[]>(
        Prisma.sql`SELECT * FROM ${Prisma.raw(TABLES[kind])} WHERE ${where} ORDER BY "createdAt" DESC,id ASC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
      ),
      this.prisma.$queryRaw<Array<{ total: number }>>(
        Prisma.sql`SELECT count(*)::int AS total FROM ${Prisma.raw(TABLES[kind])} WHERE ${where}`,
      ),
    ]);
    return { items, total: counts[0].total, page, pageSize };
  }
  async detail(kind: CommercialKind, id: string, current: AuthenticatedUser) {
    const owner = this.owner(current);
    const row = await this.row(this.prisma, kind, owner, id);
    if (kind === "plans") {
      const versions = await this.prisma.$queryRaw(
        Prisma.sql`SELECT * FROM commercial_plan_versions WHERE "ownerTenantId"=${owner} AND "planId"=${id} ORDER BY number DESC`,
      );
      return { ...row, versions };
    }
    if (kind === "contracts" || kind === "invoices") {
      const table =
        kind === "contracts" ? "commercial_contract_history" : "commercial_invoice_history";
      const key = kind === "contracts" ? '"contractId"' : '"invoiceId"';
      const history = await this.prisma.$queryRaw(
        Prisma.sql`SELECT * FROM ${Prisma.raw(table)} WHERE "ownerTenantId"=${owner} AND ${Prisma.raw(key)}=${id} ORDER BY number DESC`,
      );
      return { ...row, history };
    }
    return row;
  }

  async saveProduct(id: string | null, input: ProductInput, current: AuthenticatedUser) {
    const owner = this.owner(current);
    return this.transaction(async (tx) => {
      const previous = id ? await this.row(tx, "products", owner, id, true) : null;
      if (previous) this.revision(previous, input.expectedRevision);
      const data = normalizeProduct(input, previous?.items);
      id ??= randomUUID();
      if (previous)
        await tx.$executeRaw(
          Prisma.sql`UPDATE commercial_products SET code=${data.code},name=${data.name},description=${data.description},icon=${data.icon},status=${data.status},items=${JSON.stringify(data.items)}::jsonb,revision=revision+1,"updatedAt"=NOW() WHERE "ownerTenantId"=${owner} AND id=${id}`,
        );
      else
        await tx.$executeRaw(
          Prisma.sql`INSERT INTO commercial_products (id,"ownerTenantId",code,name,description,icon,status,items,"updatedAt") VALUES (${id},${owner},${data.code},${data.name},${data.description},${data.icon},${data.status},${JSON.stringify(data.items)}::jsonb,NOW())`,
        );
      const row = await this.row(tx, "products", owner, id);
      await this.audit(
        tx,
        owner,
        current.userId,
        previous ? "product.updated" : "product.created",
        id,
        previous,
        row,
        "Product catalog change",
      );
      return row;
    });
  }
  async archive(
    kind: "products" | "plans",
    id: string,
    expectedRevision: number,
    current: AuthenticatedUser,
  ) {
    const owner = this.owner(current);
    return this.transaction(async (tx) => {
      const previous = await this.row(tx, kind, owner, id, true);
      this.revision(previous, expectedRevision);
      await tx.$executeRaw(
        Prisma.sql`UPDATE ${Prisma.raw(TABLES[kind])} SET "archivedAt"=NOW(),status='INACTIVE',revision=revision+1,"updatedAt"=NOW() WHERE "ownerTenantId"=${owner} AND id=${id}`,
      );
      await this.audit(
        tx,
        owner,
        current.userId,
        kind + ".archived",
        id,
        previous,
        { id, archived: true },
        "Archive preserves references and historical snapshots",
      );
      return { id, archived: true };
    });
  }

  async savePlan(id: string | null, input: PlanInput, current: AuthenticatedUser) {
    const owner = this.owner(current);
    const code = text(input.code, 80);
    const name = text(input.name);
    const coin = currency(input.currency);
    const price = money(input.priceCents);
    if (!["ACTIVE", "INACTIVE"].includes(input.status))
      throw new BadRequestException("Situação de plano inválida.");
    if (!Array.isArray(input.composition)) throw new BadRequestException("Composição inválida.");
    return this.transaction(async (tx) => {
      const previous = id ? await this.row(tx, "plans", owner, id, true) : null;
      if (previous) this.revision(previous, input.expectedRevision);
      const products: Row[] = [];
      const ids = input.composition.map((row) => {
        if (!row || typeof row.productId !== "string")
          throw new BadRequestException("Produto inválido.");
        return row.productId;
      });
      for (const productId of [...new Set(ids)].sort())
        products.push(await this.row(tx, "products", owner, productId, true));
      const composition = buildComposition(input.composition, products);
      id ??= randomUUID();
      if (previous)
        await tx.$executeRaw(
          Prisma.sql`UPDATE commercial_plans SET code=${code},name=${name},status=${input.status},currency=${coin},"priceCents"=${price},composition=${JSON.stringify(composition.snapshot)}::jsonb,revision=revision+1,version=version+1,"updatedAt"=NOW() WHERE "ownerTenantId"=${owner} AND id=${id}`,
        );
      else
        await tx.$executeRaw(
          Prisma.sql`INSERT INTO commercial_plans (id,"ownerTenantId",code,name,status,currency,"priceCents",composition,"updatedAt") VALUES (${id},${owner},${code},${name},${input.status},${coin},${price},${JSON.stringify(composition.snapshot)}::jsonb,NOW())`,
        );
      const row = await this.row(tx, "plans", owner, id);
      await tx.$executeRaw(
        Prisma.sql`INSERT INTO commercial_plan_versions (id,"ownerTenantId","planId",number,snapshot,"actorUserId") VALUES (${randomUUID()},${owner},${id},${row.version},${JSON.stringify({ ...row, referenceCents: composition.referenceCents })}::jsonb,${current.userId})`,
      );
      await this.audit(
        tx,
        owner,
        current.userId,
        previous ? "plan.updated" : "plan.created",
        id,
        previous,
        row,
        input.reason,
      );
      return row;
    });
  }

  async saveContract(id: string | null, input: ContractInput, current: AuthenticatedUser) {
    const owner = this.owner(current);
    const code = text(input.code, 80);
    const startsAt = calendarDate(input.startsAt);
    const endsAt = input.endsAt ? calendarDate(input.endsAt) : null;
    if (endsAt && endsAt < startsAt) throw new BadRequestException("Fim anterior ao início.");
    return this.transaction(async (tx) => {
      const previous = id ? await this.row(tx, "contracts", owner, id, true) : null;
      if (previous) {
        this.revision(previous, input.expectedRevision);
        if (!input.confirmChange) throw new BadRequestException("Confirme a alteração contratual.");
        if (previous.status === "CANCELLED")
          throw new ConflictException("Contrato cancelado não pode ser alterado.");
      }
      const customers = await tx.$queryRaw<Array<{ id: string; name: string }>>(
        Prisma.sql`SELECT id,name FROM customers WHERE "tenantId"=${owner} AND id=${input.customerId} AND "archivedAt" IS NULL AND status='ACTIVE' FOR SHARE`,
      );
      if (!customers[0]) throw new NotFoundException("Cliente comercial não encontrado.");
      const plan = await this.row(tx, "plans", owner, input.planId, true);
      if (plan.status !== "ACTIVE") throw new BadRequestException("Plano inativo.");
      if (plan.revision !== input.expectedPlanRevision)
        throw new ConflictException({ code: "COMMERCIAL_PLAN_CHANGED" });
      const versions = await tx.$queryRaw<Array<{ id: string; snapshot: Prisma.JsonValue }>>(
        Prisma.sql`SELECT id,snapshot FROM commercial_plan_versions WHERE "ownerTenantId"=${owner} AND "planId"=${plan.id} AND number=${plan.version}`,
      );
      if (!versions[0]) throw new ConflictException("Versão do plano indisponível.");
      const amount = money(input.amountCents ?? previous?.amountCents ?? plan.priceCents);
      const discount = money(input.discountCents ?? previous?.discountCents ?? 0);
      if (discount > amount)
        throw new BadRequestException("Desconto maior que o valor contratado.");
      const snapshot = {
        plan: versions[0].snapshot,
        customer: customers[0],
        amountCents: amount,
        discountCents: discount,
        currency: plan.currency,
      };
      id ??= randomUUID();
      if (previous)
        await tx.$executeRaw(
          Prisma.sql`UPDATE commercial_contracts SET code=${code},"customerId"=${input.customerId},"planId"=${plan.id},"planVersionId"=${versions[0].id},currency=${plan.currency},"amountCents"=${amount},"discountCents"=${discount},"startsAt"=${startsAt},"endsAt"=${endsAt},"compositionSnapshot"=${JSON.stringify(plan.composition)}::jsonb,"commercialSnapshot"=${JSON.stringify(snapshot)}::jsonb,revision=revision+1,"updatedAt"=NOW() WHERE "ownerTenantId"=${owner} AND id=${id}`,
        );
      else
        await tx.$executeRaw(
          Prisma.sql`INSERT INTO commercial_contracts (id,"ownerTenantId","customerId","planId","planVersionId",code,currency,"amountCents","discountCents","startsAt","endsAt","compositionSnapshot","commercialSnapshot","updatedAt") VALUES (${id},${owner},${input.customerId},${plan.id},${versions[0].id},${code},${plan.currency},${amount},${discount},${startsAt},${endsAt},${JSON.stringify(plan.composition)}::jsonb,${JSON.stringify(snapshot)}::jsonb,NOW())`,
        );
      const row = await this.row(tx, "contracts", owner, id);
      await this.history(
        tx,
        "contracts",
        row,
        current.userId,
        previous ? "UPDATED" : "CREATED",
        input.reason,
      );
      await this.audit(
        tx,
        owner,
        current.userId,
        previous ? "contract.updated" : "contract.created",
        id,
        previous,
        row,
        input.reason,
      );
      return row;
    });
  }
  async cancelContract(
    id: string,
    expectedRevision: number,
    reason: string,
    current: AuthenticatedUser,
  ) {
    const owner = this.owner(current);
    return this.transaction(async (tx) => {
      const previous = await this.row(tx, "contracts", owner, id, true);
      this.revision(previous, expectedRevision);
      if (previous.status === "CANCELLED") throw new ConflictException("Contrato já cancelado.");
      await tx.$executeRaw(
        Prisma.sql`UPDATE commercial_contracts SET status='CANCELLED',"cancelledAt"=NOW(),revision=revision+1,"updatedAt"=NOW() WHERE "ownerTenantId"=${owner} AND id=${id}`,
      );
      const row = await this.row(tx, "contracts", owner, id);
      await this.history(tx, "contracts", row, current.userId, "CANCELLED", reason);
      await this.audit(tx, owner, current.userId, "contract.cancelled", id, previous, row, reason);
      return row; // Existing invoices and all tenant data are deliberately preserved.
    });
  }

  async createInvoice(input: InvoiceInput, current: AuthenticatedUser) {
    const owner = this.owner(current);
    const key = text(input.idempotencyKey, 100);
    const dueAt = calendarDate(input.dueAt);
    const referenceAt = calendarDate(input.referenceAt);
    const fingerprint = commercialFingerprint({
      contractId: input.contractId,
      dueAt: dueAt.toISOString(),
      referenceAt: referenceAt.toISOString(),
    });
    return this.transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${owner}),hashtext(${"invoice:" + key}))::text`,
      );
      const operations = await tx.$queryRaw<Array<{ fingerprint: string; entityId: string }>>(
        Prisma.sql`SELECT fingerprint,"entityId" FROM commercial_operations WHERE "ownerTenantId"=${owner} AND operation='invoice.create' AND key=${key}`,
      );
      if (operations[0]) {
        if (operations[0].fingerprint !== fingerprint)
          throw new ConflictException({ code: "COMMERCIAL_IDEMPOTENCY_CONFLICT" });
        return this.row(tx, "invoices", owner, operations[0].entityId);
      }
      const contract = await this.row(tx, "contracts", owner, input.contractId, true);
      if (contract.status !== "ACTIVE") throw new BadRequestException("Contrato não está ativo.");
      const year = referenceAt.getUTCFullYear();
      if (year < 1900 || year > 9999) throw new BadRequestException("Competência inválida.");
      const counters = await tx.$queryRaw<Array<{ lastNumber: number }>>(
        Prisma.sql`INSERT INTO commercial_invoice_counters ("ownerTenantId",year,"lastNumber") VALUES (${owner},${year},1) ON CONFLICT ("ownerTenantId",year) DO UPDATE SET "lastNumber"=commercial_invoice_counters."lastNumber"+1 RETURNING "lastNumber"`,
      );
      const number = `${year}-${String(counters[0].lastNumber).padStart(6, "0")}`;
      const id = randomUUID();
      const total = money(contract.amountCents - contract.discountCents);
      await tx.$executeRaw(
        Prisma.sql`INSERT INTO commercial_invoices (id,"ownerTenantId","contractId","contractRevision","commercialSnapshot",number,currency,"totalCents","dueAt","referenceAt","updatedAt") VALUES (${id},${owner},${contract.id},${contract.revision},${JSON.stringify(contract.commercialSnapshot)}::jsonb,${number},${contract.currency},${total},${dueAt},${referenceAt},NOW())`,
      );
      const row = await this.row(tx, "invoices", owner, id);
      await this.history(tx, "invoices", row, current.userId, "CREATED", input.reason);
      await this.audit(tx, owner, current.userId, "invoice.created", id, null, row, input.reason);
      await tx.$executeRaw(
        Prisma.sql`INSERT INTO commercial_operations (id,"ownerTenantId",operation,key,fingerprint,"entityId") VALUES (${randomUUID()},${owner},'invoice.create',${key},${fingerprint},${id})`,
      );
      return row;
    });
  }
  async invoiceStatus(
    id: string,
    expectedRevision: number,
    status: "PAID" | "VOID",
    reason: string,
    current: AuthenticatedUser,
  ) {
    const owner = this.owner(current);
    if (!["PAID", "VOID"].includes(status))
      throw new BadRequestException("Situação financeira inválida.");
    return this.transaction(async (tx) => {
      const previous = await this.row(tx, "invoices", owner, id, true);
      this.revision(previous, expectedRevision);
      if (previous.status !== "OPEN")
        throw new ConflictException("Somente fatura aberta pode ser baixada ou anulada.");
      await tx.$executeRaw(
        Prisma.sql`UPDATE commercial_invoices SET status=${status},"paidCents"=${status === "PAID" ? previous.totalCents : 0},revision=revision+1,"updatedAt"=NOW() WHERE "ownerTenantId"=${owner} AND id=${id}`,
      );
      const row = await this.row(tx, "invoices", owner, id);
      await this.history(tx, "invoices", row, current.userId, status, reason);
      await this.audit(
        tx,
        owner,
        current.userId,
        "invoice." + status.toLowerCase(),
        id,
        previous,
        row,
        reason,
      );
      return row;
    });
  }
}
