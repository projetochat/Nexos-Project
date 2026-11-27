import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma } from "../generated/prisma";
import type { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import { validateDashboardComponents } from "../common/dashboard-component-configuration";
export const SUBSCRIPTION_DASHBOARD_METRICS = [
  "productsActive",
  "plansActive",
  "contractsActive",
  "invoiced",
  "paid",
  "outstanding",
  "overdue",
  "invoicesStatus",
  "contractsStatus",
] as const;
function internal(current: AuthenticatedUser) {
  if (process.env.TRIXUS_COMMERCIAL_SUBSCRIPTIONS_ENABLED !== "true")
    throw new ServiceUnavailableException({ code: "SUBSCRIPTIONS_NOT_ENABLED" });
  if (
    !current.tenantId ||
    !current.membershipId ||
    current.portalAccessId ||
    current.roleKey === "customer_portal" ||
    current.surface !== "tenant"
  )
    throw new ForbiddenException("Dashboard disponível somente para usuários internos da empresa.");
}
export function nominalToday(timezone: string, now: Date) {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const field = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${field("year")}-${field("month")}-${field("day")}`;
}
function safe(value: string | number | bigint | null) {
  const n = Number(value ?? 0);
  if (!Number.isSafeInteger(n))
    throw new ServiceUnavailableException("O total excede a precisão disponível.");
  return n;
}
async function subscriptionDashboardResult(
  db: PrismaService,
  current: AuthenticatedUser,
  month?: string,
  currency = "BRL",
  now = new Date(),
  filters: {
    from?: string;
    to?: string;
    planId?: string;
    productId?: string;
    drillGroup?: string;
    drillSegment?: string;
    page?: number;
  } = {},
) {
  internal(current);
  if (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency))
    throw new BadRequestException("Moeda inválida.");
  return db.$transaction(
    async (tx) => {
      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: current.tenantId },
        select: { timezone: true },
      });
      const today = nominalToday(tenant.timezone, now);
      const period = month ?? today.slice(0, 7);
      if (typeof period !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period))
        throw new BadRequestException("Competência inválida.");
      const [year, number] = period.split("-").map(Number);
      if (year < 2000 || year > 2200) throw new BadRequestException("Competência inválida.");
      const from = new Date(Date.UTC(year, number - 1, 1)),
        to = new Date(Date.UTC(year, number, 1)),
        nominalDate = new Date(today + "T00:00:00Z");
      const plans = await tx.commercialPlan.findMany({
        where: { ownerTenantId: current.tenantId, archivedAt: null },
        select: { id: true, name: true, currency: true, composition: true },
        orderBy: { name: "asc" },
      });
      const products = await tx.commercialProduct.findMany({
        where: { ownerTenantId: current.tenantId, archivedAt: null },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      });
      if (filters.productId && !products.some((product) => product.id === filters.productId))
        throw new BadRequestException("Produto do dashboard inválido.");
      const planProductIds = (composition: Prisma.JsonValue) =>
        Array.isArray(composition)
          ? composition.flatMap((item) =>
              item &&
              typeof item === "object" &&
              !Array.isArray(item) &&
              typeof item.productId === "string"
                ? [item.productId]
                : [],
            )
          : [];
      const availablePlans = filters.productId
        ? plans.filter((plan) => planProductIds(plan.composition).includes(filters.productId!))
        : plans;
      const selectedPlan = filters.planId
        ? availablePlans.find((plan) => plan.id === filters.planId)
        : undefined;
      if (filters.planId && !selectedPlan)
        throw new BadRequestException("Plano do dashboard inválido.");
      const selectedCurrency = selectedPlan?.currency ?? currency;
      let rangeFrom = from,
        rangeTo = to;
      if (filters.from || filters.to) {
        if (
          !filters.from ||
          !filters.to ||
          !/^\d{4}-\d{2}-\d{2}$/.test(filters.from) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(filters.to)
        )
          throw new BadRequestException("Período inválido.");
        rangeFrom = new Date(filters.from + "T00:00:00Z");
        rangeTo = new Date(filters.to + "T00:00:00Z");
        if (
          !Number.isFinite(rangeFrom.getTime()) ||
          !Number.isFinite(rangeTo.getTime()) ||
          rangeFrom.toISOString().slice(0, 10) !== filters.from ||
          rangeTo.toISOString().slice(0, 10) !== filters.to ||
          rangeFrom > rangeTo
        )
          throw new BadRequestException("Período inválido.");
        rangeTo.setUTCDate(rangeTo.getUTCDate() + 1);
      }
      const matchingPlanIds = availablePlans.map((plan) => plan.id);
      const planScope = selectedPlan
        ? { planId: selectedPlan.id }
        : filters.productId
          ? { planId: { in: matchingPlanIds } }
          : {};
      const productIds =
        selectedPlan && Array.isArray(selectedPlan.composition)
          ? selectedPlan.composition.flatMap((item) =>
              item &&
              typeof item === "object" &&
              !Array.isArray(item) &&
              typeof item.productId === "string"
                ? [item.productId]
                : [],
            )
          : [];
      const invoiceScope = Prisma.sql`"ownerTenantId"=${current.tenantId} AND currency=${selectedCurrency} AND "referenceAt">=${rangeFrom} AND "referenceAt"<${rangeTo} ${selectedPlan ? Prisma.sql`AND "commercialSnapshot"->'plan'->>'id'=${selectedPlan.id}` : Prisma.empty} ${filters.productId ? Prisma.sql`AND EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof("commercialSnapshot"->'plan'->'composition')='array' THEN "commercialSnapshot"->'plan'->'composition' ELSE '[]'::jsonb END) item WHERE item->>'productId'=${filters.productId})` : Prisma.empty}`;
      const contractScope = {
        ownerTenantId: current.tenantId,
        currency: selectedCurrency,
        ...planScope,
      };
      if (filters.drillGroup !== undefined || filters.drillSegment !== undefined) {
        const group = filters.drillGroup,
          segment = filters.drillSegment;
        const isInvoice = group === "invoicesStatus";
        if (
          (!isInvoice && group !== "contractsStatus") ||
          typeof segment !== "string" ||
          !(isInvoice ? ["OPEN", "PAID", "VOID"] : ["ACTIVE", "CANCELLED"]).includes(segment)
        )
          throw new BadRequestException("Segmento de assinaturas inválido.");
        const grant = isInvoice ? "subscriptions.finance.read" : "subscriptions.contracts.read";
        if (!current.permissions?.includes(grant))
          throw new ForbiddenException("Permissão insuficiente.");
        const page = filters.page ?? 1,
          pageSize = 25;
        if (!Number.isInteger(page) || page < 1 || page > 100000)
          throw new BadRequestException("Paginação inválida.");
        if (isInvoice) {
          const items = await tx.$queryRaw<
            Array<{
              id: string;
              number: string;
              status: string;
              currency: string;
              amountCents: number;
              date: Date;
            }>
          >(
            Prisma.sql`SELECT id,number,status,currency,"totalCents" AS "amountCents","referenceAt" AS date FROM commercial_invoices WHERE ${invoiceScope} AND status=${segment} ORDER BY "referenceAt" DESC,id ASC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
          );
          const [count] = await tx.$queryRaw<Array<{ total: bigint }>>(
            Prisma.sql`SELECT count(*) total FROM commercial_invoices WHERE ${invoiceScope} AND status=${segment}`,
          );
          return { kind: "invoices", items, total: safe(count.total), page, pageSize };
        }
        const where = { ...contractScope, status: segment };
        const items = await tx.commercialContract.findMany({
          where,
          select: {
            id: true,
            code: true,
            status: true,
            currency: true,
            amountCents: true,
            startsAt: true,
          },
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        });
        const total = await tx.commercialContract.count({ where });
        return {
          kind: "contracts",
          items: items.map((item) => ({
            id: item.id,
            number: item.code,
            status: item.status,
            currency: item.currency,
            amountCents: item.amountCents,
            date: item.startsAt,
          })),
          total,
          page,
          pageSize,
        };
      }
      const [productsActive, plansActive, contractsActive, contractsByStatus, invoices] =
        await Promise.all([
          tx.commercialProduct.count({
            where: {
              ownerTenantId: current.tenantId,
              status: "ACTIVE",
              archivedAt: null,
              ...(filters.productId
                ? { id: filters.productId }
                : selectedPlan
                  ? { id: { in: productIds } }
                  : {}),
            },
          }),
          tx.commercialPlan.count({
            where: {
              ownerTenantId: current.tenantId,
              status: "ACTIVE",
              archivedAt: null,
              currency: selectedCurrency,
              ...(selectedPlan
                ? { id: selectedPlan.id }
                : filters.productId
                  ? { id: { in: matchingPlanIds } }
                  : {}),
            },
          }),
          tx.commercialContract.count({
            where: {
              ownerTenantId: current.tenantId,
              status: "ACTIVE",
              currency: selectedCurrency,
              ...planScope,
            },
          }),
          tx.commercialContract.groupBy({
            by: ["status"],
            where: contractScope,
            _count: { _all: true },
          }),
          tx.$queryRaw<
            Array<{
              status: string;
              count: number;
              totalCents: string;
              paidCents: string;
              outstandingCents: string;
              overdueCents: string;
            }>
          >(
            Prisma.sql`SELECT status,COUNT(*)::int AS count,COALESCE(SUM("totalCents"),0)::text AS "totalCents",COALESCE(SUM("paidCents"),0)::text AS "paidCents",COALESCE(SUM(GREATEST("totalCents"-"paidCents",0)),0)::text AS "outstandingCents",COALESCE(SUM(CASE WHEN "dueAt"<${nominalDate} THEN GREATEST("totalCents"-"paidCents",0) ELSE 0 END),0)::text AS "overdueCents" FROM commercial_invoices WHERE ${invoiceScope} GROUP BY status ORDER BY status`,
          ),
        ]);
      const rows = invoices.map((row) => ({
        ...row,
        totalCents: safe(row.totalCents),
        paidCents: safe(row.paidCents),
        outstandingCents: safe(row.outstandingCents),
        overdueCents: safe(row.overdueCents),
      }));
      const sum = (
        statuses: string[],
        key: "totalCents" | "paidCents" | "outstandingCents" | "overdueCents",
      ) =>
        safe(
          rows
            .filter((row) => statuses.includes(row.status))
            .reduce((total, row) => total + row[key], 0),
        );
      return {
        drillDownSupported: true,
        currency: selectedCurrency,
        period: filters.from && filters.to ? `${filters.from} a ${filters.to}` : period,
        filters: {
          plans: availablePlans.map(({ id, name, currency }) => ({ id, name, currency })),
          products,
        },
        referenceBasis: "competencia",
        productsActive,
        plansActive,
        contractsActive,
        contractsByStatus: contractsByStatus.map((row) => ({
          status: row.status,
          total: row._count._all,
        })),
        invoicesByStatus: rows.map((row) => ({ status: row.status, total: row.count })),
        totals: {
          invoicedCents: sum(["OPEN", "PAID"], "totalCents"),
          paidCents: sum(["PAID"], "paidCents"),
          outstandingCents: sum(["OPEN"], "outstandingCents"),
          overdueCents: sum(["OPEN"], "overdueCents"),
        },
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
}
export async function subscriptionDashboard(
  db: PrismaService,
  current: AuthenticatedUser,
  month?: string,
  currency = "BRL",
  now = new Date(),
  filters: { from?: string; to?: string; planId?: string; productId?: string } = {},
) {
  const result = await subscriptionDashboardResult(db, current, month, currency, now, filters);
  if (!result.referenceBasis) throw new BadRequestException("Resposta de dashboard inválida.");
  return result as Extract<
    Awaited<ReturnType<typeof subscriptionDashboardResult>>,
    { referenceBasis: string }
  >;
}
export async function subscriptionDashboardDetails(
  db: PrismaService,
  current: AuthenticatedUser,
  month: string | undefined,
  currency: string | undefined,
  now: Date,
  filters: {
    from?: string;
    to?: string;
    planId?: string;
    productId?: string;
    drillGroup?: string;
    drillSegment?: string;
    page?: number;
  },
) {
  const result = await subscriptionDashboardResult(db, current, month, currency, now, filters);
  if (!result.kind) throw new BadRequestException("Segmento de assinaturas obrigatório.");
  return result as Extract<
    Awaited<ReturnType<typeof subscriptionDashboardResult>>,
    { kind: string }
  >;
}

export async function readSubscriptionDashboard(db: PrismaService, current: AuthenticatedUser) {
  internal(current);
  const rows = await db.$queryRaw<Array<{ revision: number; configuration: unknown }>>(
    Prisma.sql`SELECT "revision","configuration" FROM subscription_dashboard_configurations WHERE "tenantId"=${current.tenantId}`,
  );
  return {
    revision: rows[0]?.revision ?? 0,
    components: rows[0]?.configuration
      ? validateDashboardComponents(rows[0].configuration, SUBSCRIPTION_DASHBOARD_METRICS)
      : null,
    canConfigure: current.permissions?.includes("subscriptions.dashboard.configure") === true,
  };
}
export async function saveSubscriptionDashboard(
  db: PrismaService,
  current: AuthenticatedUser,
  expected: number,
  value: unknown,
) {
  internal(current);
  if (!current.permissions?.includes("subscriptions.dashboard.configure"))
    throw new ForbiddenException("Permissão insuficiente.");
  if (!Number.isSafeInteger(expected) || expected < 0)
    throw new BadRequestException("Revisão inválida.");
  const components =
    value === null ? null : validateDashboardComponents(value, SUBSCRIPTION_DASHBOARD_METRICS);
  return db.$transaction(async (tx) => {
    await tx.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${"subscription-dashboard:" + current.tenantId},0))::text`,
    );
    const before = await tx.$queryRaw<Array<{ revision: number }>>(
      Prisma.sql`SELECT revision FROM subscription_dashboard_configurations WHERE "tenantId"=${current.tenantId} FOR UPDATE`,
    );
    if ((before[0]?.revision ?? 0) !== expected)
      throw new ConflictException(
        "O dashboard foi alterado por outra pessoa. Reabra antes de salvar.",
      );
    const rows = await tx.$queryRaw<Array<{ revision: number }>>(
      Prisma.sql`INSERT INTO subscription_dashboard_configurations ("tenantId",revision,configuration,"updatedAt") VALUES(${current.tenantId},1,${JSON.stringify(components)}::jsonb,NOW()) ON CONFLICT ("tenantId") DO UPDATE SET revision=subscription_dashboard_configurations.revision+1,configuration=EXCLUDED.configuration,"updatedAt"=NOW() RETURNING revision`,
    );
    return { revision: rows[0].revision, components, canConfigure: true };
  });
}
