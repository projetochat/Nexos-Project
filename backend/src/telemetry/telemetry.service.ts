import { searchSqlText } from "../common/search-where";
import { normalizeSearchText } from "../common/search-text";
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
import type { AuthenticatedUser } from "../auth/auth.types";
import { telemetryDirectoryPort } from "./telemetry-directory";
import { PostgresTelemetryStore } from "./telemetry-postgres";
import { command, ingest } from "./telemetry-store";
import {
  assertInternal,
  instant,
  requiredText,
  TelemetryDomainError,
  type Occurrence,
  type OccurrenceCommand,
} from "./telemetry-domain";
export type TelemetryQuery = {
  drillGroup?: string;
  drillSegment?: string;
  from?: string;
  to?: string;
  customerId?: string;
  vehicleId?: string;
  integrationId?: string;
  eventCode?: string;
  severity?: string;
  status?: string;
  membershipId?: string;
  search?: string;
  page?: string;
  pageSize?: string;
  sortBy?: string;
  sortDirection?: string;
};
@Injectable()
export class TelemetryService {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}
  private scope(c: AuthenticatedUser) {
    try {
      assertInternal(c);
      if (c.roleKey === "customer_portal") throw Error();
    } catch {
      throw new ForbiddenException({ code: "TELEMETRY_INTERNAL_ACCESS_REQUIRED" });
    }
  }
  private source() {
    return Prisma.sql`(SELECT o.tenant_id,o.id,o.version,o.data || jsonb_build_object('customerName',c.name,'plate',CASE WHEN v.data->>'withoutPlate'='false' THEN v.data->>'identification' ELSE null END,'vehicleName',v.data->>'identification','platformName',i.data->>'name','operatorName',m.presentation_name) data
    FROM trixus_telemetry.occurrences o
    LEFT JOIN trixus_telemetry.vehicle_bindings v ON v.tenant_id=o.tenant_id AND v.data->>'id'=o.data->>'vehicleId'
    LEFT JOIN customers c ON c."tenantId"=o.tenant_id AND c.id=o.data->>'customerId'
    LEFT JOIN trixus_telemetry.integrations i ON i.tenant_id=o.tenant_id AND i.id=o.data->>'integrationId'
    LEFT JOIN tenant_memberships m ON m."tenantId"=o.tenant_id AND m.id=o.data->>'assignedMembershipId'
    ) AS records`;
  }
  private where(q: TelemetryQuery, c: AuthenticatedUser) {
    this.scope(c);
    const clauses = [Prisma.sql`tenant_id=${c.tenantId}`];
    if (q.from) clauses.push(Prisma.sql`data->>'occurredAt'>=${instant(q.from)}`);
    if (q.to) clauses.push(Prisma.sql`data->>'occurredAt'<${instant(q.to)}`);
    if (q.from && q.to && instant(q.from) >= instant(q.to))
      throw new BadRequestException("Período inválido.");
    const fields = [
      "customerId",
      "vehicleId",
      "integrationId",
      "eventCode",
      "severity",
      "status",
      "membershipId",
    ] as const;
    if (q.severity && !["normal", "alert", "urgent"].includes(q.severity))
      throw new BadRequestException("Classificação inválida.");
    if (q.status && !["new", "in_treatment", "awaiting_customer", "completed"].includes(q.status))
      throw new BadRequestException("Situação inválida.");
    for (const field of fields)
      if (q[field])
        clauses.push(
          Prisma.sql`data->>${field === "membershipId" ? "assignedMembershipId" : field}=${requiredText(q[field])}`,
        );
    if (q.search) {
      const term = normalizeSearchText(requiredText(q.search, 200));
      clauses.push(
        Prisma.sql`(strpos(${searchSqlText(Prisma.sql`data->>'name'`)},${term}) > 0 OR strpos(${searchSqlText(Prisma.sql`data->>'externalEventId'`)},${term}) > 0 OR strpos(${searchSqlText(Prisma.sql`data->>'plate'`)},${term}) > 0 OR strpos(${searchSqlText(Prisma.sql`data->>'customerName'`)},${term}) > 0)`,
      );
    }
    if (q.drillGroup !== undefined || q.drillSegment !== undefined) {
      const groups: Record<string, string> = {
        severity: "severity",
        customers: "customerName",
        operators: "operatorName",
        types: "name",
        vehicles: "plate",
      };
      if (
        typeof q.drillGroup !== "string" ||
        !Object.hasOwn(groups, q.drillGroup) ||
        typeof q.drillSegment !== "string" ||
        q.drillSegment.length > 500
      )
        throw new BadRequestException("Segmento de telemetria inválido.");
      clauses.push(
        Prisma.sql`coalesce(data->>${groups[q.drillGroup]},'Não informado')=${q.drillSegment}`,
      );
    }
    return Prisma.join(clauses, " AND ");
  }
  async list(q: TelemetryQuery, c: AuthenticatedUser) {
    try {
      const where = this.where(q, c);
      const allowedSort = [
        "name",
        "customerName",
        "plate",
        "platformName",
        "severity",
        "status",
        "operatorName",
        "occurredAt",
      ];
      if (
        q.sortBy !== undefined &&
        (typeof q.sortBy !== "string" || !allowedSort.includes(q.sortBy))
      )
        throw new BadRequestException("Ordenação inválida.");
      if (q.sortDirection !== undefined && !["asc", "desc"].includes(q.sortDirection))
        throw new BadRequestException("Direção inválida.");
      const sortKey = q.sortBy ?? "occurredAt";
      const sortDirection =
        q.sortBy && q.sortDirection === "asc" ? Prisma.sql`ASC` : Prisma.sql`DESC`;

      const page = Number(q.page ?? 1),
        pageSize = Number(q.pageSize ?? 25);
      if (
        !Number.isSafeInteger(page) ||
        page < 1 ||
        page > 1000000 ||
        ![10, 25, 50, 100].includes(pageSize)
      )
        throw new BadRequestException("Paginação inválida.");
      return await this.db.$transaction(
        async (tx) => {
          const [items, counts] = await Promise.all([
            tx.$queryRaw<Array<{ data: Occurrence }>>(
              Prisma.sql`SELECT data FROM ${this.source()} WHERE ${where} ORDER BY data->>${sortKey} ${sortDirection},id DESC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
            ),
            tx.$queryRaw<Array<{ status: string; severity: string; total: bigint }>>(
              Prisma.sql`SELECT data->>'status' status,data->>'severity' severity,count(*) total FROM ${this.source()} WHERE ${where} GROUP BY data->>'status',data->>'severity'`,
            ),
          ]);
          const statuses: Record<string, number> = {
            new: 0,
            in_treatment: 0,
            awaiting_customer: 0,
            completed: 0,
          };
          const severity: Record<string, number> = { normal: 0, alert: 0, urgent: 0 };
          let total = 0;
          for (const row of counts) {
            const n = Number(row.total);
            total += n;
            statuses[row.status] += n;
            severity[row.severity] += n;
          }
          return {
            items: items.map((r) => r.data),
            total,
            page,
            pageSize,
            summary: { total, statuses, severity },
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );
    } catch (e) {
      return this.error(e);
    }
  }
  async dashboard(q: TelemetryQuery, c: AuthenticatedUser) {
    let where: Prisma.Sql;
    try {
      where = this.where(q, c);
    } catch (error) {
      return this.error(error);
    }
    return this.db.$transaction(
      async (tx) => {
        const groups = async (field: string) => {
          const values = await tx.$queryRaw<Array<{ label: string; total: bigint }>>(
            Prisma.sql`SELECT coalesce(data->>${field},'Não informado') label,count(*) total FROM ${this.source()} WHERE ${where} GROUP BY label ORDER BY total DESC,label`,
          );
          return values.map((x) => ({ label: x.label, total: Number(x.total) }));
        };
        const [severity, customers, vehicles, operators, types, hours, counts] = await Promise.all([
          groups("severity"),
          groups("customerName"),
          groups("plate"),
          groups("operatorName"),
          groups("name"),
          tx.$queryRaw<Array<{ label: string; total: bigint }>>(
            Prisma.sql`SELECT left(data->>'occurredAt',13) label,count(*) total FROM ${this.source()} WHERE ${where} GROUP BY label ORDER BY label`,
          ),
          tx.$queryRaw<Array<{ status: string; total: bigint }>>(
            Prisma.sql`SELECT data->>'status' status,count(*) total FROM ${this.source()} WHERE ${where} GROUP BY status`,
          ),
        ]);
        const [inventory] = await tx.$queryRaw<Array<{ customers: bigint; vehicles: bigint }>>(
          Prisma.sql`SELECT count(DISTINCT customer_id) customers,count(*) vehicles FROM trixus_telemetry.vehicle_bindings WHERE tenant_id=${c.tenantId} AND data->>'active'='true'`,
        );
        const statuses = { new: 0, in_treatment: 0, awaiting_customer: 0, completed: 0 };
        for (const x of counts) statuses[x.status as keyof typeof statuses] = Number(x.total);
        return {
          total: Object.values(statuses).reduce((a, b) => a + b, 0),
          statuses,
          severity,
          customers,
          vehicles,
          operators,
          types,
          hours: hours.map((x) => ({ ...x, total: Number(x.total) })),
          inventory: {
            customers: Number(inventory.customers),
            vehicles: Number(inventory.vehicles),
          },
          communicationAvailable: false,
          drillDownSupported: true,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
  async record(
    input: {
      integrationId: string;
      vehicleExternalId?: string;
      vehicleId?: string;
      code: string;
      occurredAt: string;
      externalId: string;
    },
    c: AuthenticatedUser,
  ) {
    this.scope(c);
    const rows = await this.db.$queryRaw<Array<{ data: { provider: "ssx" | "getrak" } }>>(
      Prisma.sql`SELECT data FROM trixus_telemetry.integrations WHERE tenant_id=${c.tenantId} AND id=${input.integrationId}`,
    );
    if (!rows[0]) throw new NotFoundException("Integração não encontrada.");
    try {
      return await ingest(new PostgresTelemetryStore(this.db, telemetryDirectoryPort), {
        tenantId: c.tenantId,
        integrationId: input.integrationId,
        provider: rows[0].data.provider,
        vehicleExternalId: input.vehicleExternalId,
        vehicleId: input.vehicleId,
        code: input.code,
        occurredAt: input.occurredAt,
        externalId: input.externalId,
        receivedAt: new Date().toISOString(),
        measurements: { origin: "manual" },
      });
    } catch (e) {
      return this.error(e);
    }
  }
  async detail(id: string, c: AuthenticatedUser) {
    this.scope(c);
    const rows = await this.db.$queryRaw<Array<{ data: Occurrence }>>(
      Prisma.sql`SELECT data FROM ${this.source()} WHERE tenant_id=${c.tenantId} AND id=${id}`,
    );
    if (!rows[0]) throw new NotFoundException("Ocorrência não encontrada.");
    return rows[0].data;
  }
  async apply(id: string, version: number, input: OccurrenceCommand, c: AuthenticatedUser) {
    this.scope(c);
    const store = new PostgresTelemetryStore(this.db, telemetryDirectoryPort);
    try {
      return await command(store, c, id, version, input, new Date().toISOString());
    } catch (e) {
      return this.error(e);
    }
  }
  private error(e: unknown): never {
    if (e instanceof TelemetryDomainError) {
      if (["OCCURRENCE_CONFLICT", "EVENT_IDENTITY_CONFLICT"].includes(e.code))
        throw new ConflictException({
          code: e.code,
          message: "A ocorrência foi atualizada. Atualize a tela e tente novamente.",
        });
      if (e.code === "OCCURRENCE_NOT_FOUND")
        throw new NotFoundException("Ocorrência não encontrada.");
      if (
        ["TENANT_SCOPE_MISMATCH", "MEMBERSHIP_INACTIVE", "INTERNAL_ACCESS_REQUIRED"].includes(
          e.code,
        )
      )
        throw new ForbiddenException({ code: e.code });
      throw new BadRequestException({ code: e.code, message: "Revise os dados da ocorrência." });
    }
    throw e;
  }
}
