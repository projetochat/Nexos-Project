import { searchSqlText, foldedSearchWhere } from "../common/search-where";
import { normalizeSearchText } from "../common/search-text";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from "@nestjs/common";
import { validateDashboardComponents } from "../common/dashboard-component-configuration";
import { AttachmentSecurityScanner } from "../tickets/attachment-security-scanner";
import { decodeVehiclePhoto } from "./vehicle-photo";
import { createHash, randomUUID } from "node:crypto";
import { Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import { assertInternal, requiredText } from "./telemetry-domain";
export type ResourceKind = "integrations" | "vehicles" | "rules";
export const DASHBOARD_WIDGETS = [
  "total",
  "new",
  "in_treatment",
  "awaiting_customer",
  "completed",
  "monitoredCustomers",
  "activeVehicles",
  "severity",
  "hours",
  "customers",
  "operators",
  "types",
] as const;
const table = (kind: ResourceKind) =>
  Prisma.raw(
    "trixus_telemetry." +
      { integrations: "integrations", vehicles: "vehicle_bindings", rules: "rules" }[kind],
  );
const text = (x: unknown, max = 191) => {
  try {
    return requiredText(x, max);
  } catch {
    throw new BadRequestException("Revise os campos obrigatórios.");
  }
};
const integer = (x: unknown, min: number, max: number) => {
  if (!Number.isSafeInteger(x) || Number(x) < min || Number(x) > max)
    throw new BadRequestException("Valor numérico inválido.");
  return Number(x);
};
export function validateResource(kind: ResourceKind, input: Record<string, unknown>) {
  const allowed = {
    integrations: [
      "name",
      "provider",
      "mode",
      "baseUrl",
      "intervalMinutes",
      "active",
      "clientId",
      "vehicleId",
      "timeZone",
    ],
    vehicles: [
      "identification",
      "withoutPlate",
      "driver",
      "tracker",
      "chassis",
      "category",
      "customerId",
      "integrationId",
      "externalId",
      "active",
      "photo",
    ],
    rules: [
      "name",
      "integrationId",
      "externalCode",
      "category",
      "severity",
      "active",
      "sound",
      "volume",
      "repeatSeconds",
      "messageTemplate",
      "responseMinutes",
      "automaticCommunication",
      "followups",
      "escalation",
    ],
  }[kind];
  const emptyGetrakFieldsFromSharedSsxForm =
    kind === "integrations" && input.provider === "ssx" ? ["centralToken", "central"] : [];
  if (
    Object.keys(input).some(
      (k) =>
        !allowed.includes(k) &&
        !(emptyGetrakFieldsFromSharedSsxForm.includes(k) && input[k] === ""),
    )
  )
    throw new BadRequestException("Campo de configuração não permitido.");
  if (kind === "integrations") {
    if (
      !["getrak", "ssx"].includes(String(input.provider)) ||
      !["api", "webhook", "scheduled"].includes(String(input.mode))
    )
      throw new BadRequestException("Plataforma ou modalidade inválida.");
    const baseUrl = typeof input.baseUrl === "string" ? input.baseUrl.trim() : "";
    if (baseUrl) {
      let u: URL;
      try {
        u = new URL(baseUrl);
      } catch {
        throw new BadRequestException("Informe uma URL HTTPS válida.");
      }
      if (u.protocol !== "https:" || u.username || u.password || u.search || u.hash)
        throw new BadRequestException("Use HTTPS sem credenciais ou parâmetros na URL.");
    }
    if (input.provider === "getrak" && input.mode !== "api")
      throw new BadRequestException("A integração Getrak em tempo real usa a modalidade API.");
    if (input.provider === "ssx" && input.mode !== "api")
      throw new BadRequestException("A integração SSX Tracking usa a modalidade API.");
    if (
      input.provider === "getrak" &&
      baseUrl &&
      baseUrl.replace(/\/$/, "") !== "https://api.getrak.com"
    )
      throw new BadRequestException("A conexão Getrak utiliza o endereço oficial fixo.");
    if (input.active !== undefined && typeof input.active !== "boolean")
      throw new BadRequestException("Situação da integração inválida.");
    const active = input.active === true;
    const clientId = typeof input.clientId === "string" ? input.clientId.trim() : "";
    const vehicleId = typeof input.vehicleId === "string" ? input.vehicleId.trim() : "";
    const timeZone =
      typeof input.timeZone === "string" && input.timeZone.trim()
        ? input.timeZone.trim()
        : "America/Sao_Paulo";
    if ([clientId, vehicleId].some((value) => value.length > 191 || /[\r\n]/.test(value)))
      throw new BadRequestException("Filtros Getrak inválidos.");
    if (Boolean(clientId) !== Boolean(vehicleId))
      throw new BadRequestException(
        "Informe os dois IDs Getrak para filtrar o recebimento ou deixe ambos vazios para receber todos os eventos autorizados.",
      );
    if (input.provider === "getrak") {
      try {
        new Intl.DateTimeFormat("en-US", { timeZone }).format(0);
      } catch {
        throw new BadRequestException("Informe um fuso horário IANA válido para a integração.");
      }
    }
    return {
      name: text(input.name),
      provider: input.provider,
      mode: input.mode,
      baseUrl: input.provider === "ssx" ? "https://integration.systemsatx.com.br" : baseUrl,
      intervalMinutes: integer(
        input.intervalMinutes ?? (input.provider === "ssx" ? 1 : 60),
        1,
        10080,
      ),
      connectionStatus: "not_tested",
      credentialConfigured: false,
      lastSyncAt: null,
      active,
      ...(input.provider === "getrak" ? { clientId, vehicleId, timeZone } : {}),
    };
  }
  if (kind === "vehicles") {
    if (input.withoutPlate !== undefined && typeof input.withoutPlate !== "boolean")
      throw new BadRequestException("Informe se o veículo possui placa.");
    const withoutPlate = input.withoutPlate === true;
    let identification = text(input.identification, withoutPlate ? 191 : 10);
    if (!withoutPlate) {
      identification = identification.toUpperCase().replace(/[-\s]/g, "");
      if (!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(identification))
        throw new BadRequestException("Informe uma placa válida.");
    }
    const category = input.category ?? "";
    if (!["", "moto", "jetski", "passeio", "camionete", "caminhao"].includes(String(category)))
      throw new BadRequestException("Categoria inválida.");
    if (input.active !== undefined && typeof input.active !== "boolean")
      throw new BadRequestException("Situação inválida.");
    return {
      identification,
      withoutPlate,
      driver: input.driver ? text(input.driver, 191) : "",
      tracker: input.tracker ? text(input.tracker, 191) : "",
      chassis: input.chassis ? text(input.chassis, 30) : "",
      category,
      customerId: text(input.customerId),
      integrationId: input.integrationId ? text(input.integrationId) : null,
      externalId: input.externalId ? text(input.externalId) : null,
      active: input.active !== false,
      ...(input.photo !== undefined ? { photo: decodeVehiclePhoto(input.photo) } : {}),
    };
  }
  if (
    !["normal", "alert", "urgent"].includes(String(input.severity)) ||
    typeof input.active !== "boolean"
  )
    throw new BadRequestException("Classificação ou situação inválida.");
  if (input.automaticCommunication === true)
    throw new BadRequestException("Envio automático indisponível nesta etapa.");
  if (!["off", "beep", "bell", "urgent"].includes(String(input.sound ?? "off")))
    throw new BadRequestException("Som inválido.");
  const followups = input.followups ?? [],
    escalation = input.escalation ?? [];
  if (
    !Array.isArray(followups) ||
    followups.length > 2 ||
    !Array.isArray(escalation) ||
    escalation.length > 5
  )
    throw new BadRequestException("Quantidade de etapas inválida.");
  const messages = followups.map((value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new BadRequestException("Mensagem inválida.");
    const v = value as Record<string, unknown>;
    if (Object.keys(v).some((k) => !["text", "delayMinutes"].includes(k)))
      throw new BadRequestException("Campo de mensagem inválido.");
    return { text: text(v.text, 2000), delayMinutes: integer(v.delayMinutes, 1, 1440) };
  });
  const stages = escalation.map((value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new BadRequestException("Escalonamento inválido.");
    const v = value as Record<string, unknown>;
    if (
      Object.keys(v).some((k) => !["afterMinutes", "attempts", "target"].includes(k)) ||
      !["support", "supervisor"].includes(String(v.target))
    )
      throw new BadRequestException("Destino de escalonamento inválido.");
    return {
      afterMinutes: integer(v.afterMinutes, 1, 1440),
      attempts: integer(v.attempts, 1, 3),
      target: v.target,
    };
  });
  return {
    followups: messages,
    escalation: stages,
    name: text(input.name),
    integrationId: text(input.integrationId),
    externalCode: text(input.externalCode),
    category: input.category ? text(input.category, 80) : "",
    severity: input.severity,
    active: input.active,
    automaticCommunication: false,
    sound: input.sound ?? "off",
    volume: integer(input.volume ?? 50, 0, 100),
    repeatSeconds: integer(input.repeatSeconds ?? 0, 0, 3600),
    messageTemplate:
      typeof input.messageTemplate === "string" ? input.messageTemplate.slice(0, 2000) : "",
    responseMinutes: input.responseMinutes == null ? null : integer(input.responseMinutes, 1, 1440),
  };
}
@Injectable()
export class TelemetryCatalog {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Optional()
    @Inject(AttachmentSecurityScanner)
    private readonly scanner?: Pick<AttachmentSecurityScanner, "scan">,
  ) {}
  private scope(c: AuthenticatedUser) {
    try {
      assertInternal(c);
      if (c.roleKey === "customer_portal") throw Error();
    } catch {
      throw new ForbiddenException("Acesso interno obrigatório.");
    }
  }
  async list(
    kind: ResourceKind,
    c: AuthenticatedUser,
    q: {
      search?: string;
      page?: string;
      pageSize?: string;
      status?: string;
      category?: string;
      customerId?: string;
      integrationId?: string;
      severity?: string;
      sortBy?: string;
      sortDirection?: string;
    } = {},
  ) {
    this.scope(c);
    if (q.search !== undefined && typeof q.search !== "string")
      throw new BadRequestException("Busca inválida.");
    const page = integer(Number(q.page ?? 1), 1, 1000000);
    const pageSize = integer(Number(q.pageSize ?? 25), 1, 50);
    if (q.status !== undefined && !["", "active", "inactive"].includes(q.status))
      throw new BadRequestException("Situação inválida.");
    if (
      q.category !== undefined &&
      (typeof q.category !== "string" ||
        q.category.length > 80 ||
        (kind === "vehicles" &&
          !["", "moto", "jetski", "passeio", "camionete", "caminhao"].includes(q.category)))
    )
      throw new BadRequestException("Categoria inválida.");
    if (
      q.customerId !== undefined &&
      (typeof q.customerId !== "string" || q.customerId.length > 191)
    )
      throw new BadRequestException("Cliente inválido.");
    if ((kind !== "vehicles" && q.customerId) || (kind === "integrations" && q.category))
      throw new BadRequestException("Filtro indisponível neste cadastro.");
    if (
      q.integrationId !== undefined &&
      (typeof q.integrationId !== "string" || q.integrationId.length > 191)
    )
      throw new BadRequestException("Plataforma inválida.");
    if (
      q.severity !== undefined &&
      (typeof q.severity !== "string" || !["", "normal", "alert", "urgent"].includes(q.severity))
    )
      throw new BadRequestException("Classificação inválida.");
    if (kind !== "rules" && (q.integrationId || q.severity))
      throw new BadRequestException("Filtro indisponível neste cadastro.");
    const integration = q.integrationId
      ? Prisma.sql`AND data->>'integrationId'=${q.integrationId}`
      : Prisma.empty;
    const severity = q.severity ? Prisma.sql`AND data->>'severity'=${q.severity}` : Prisma.empty;
    const category = q.category ? Prisma.sql`AND data->>'category'=${q.category}` : Prisma.empty;
    const customer = q.customerId
      ? Prisma.sql`AND data->>'customerId'=${q.customerId}`
      : Prisma.empty;
    const visible = kind === "vehicles" ? Prisma.sql`AND data->>'deletedAt' IS NULL` : Prisma.empty;
    const status = q.status
      ? Prisma.sql`AND data->>'active'=${q.status === "active" ? "true" : "false"}`
      : Prisma.empty;
    const term = normalizeSearchText((q.search ?? "").slice(0, 200));
    const label =
      kind === "vehicles" ? Prisma.sql`data->>'identification'` : Prisma.sql`data->>'name'`;
    const sortFields =
      kind === "vehicles"
        ? [
            "identification",
            "category",
            "customerName",
            "driver",
            "tracker",
            "integrationName",
            "active",
          ]
        : ["name", "externalCode", "category", "severity", "integrationName", "active"];
    if (q.sortBy !== undefined && (typeof q.sortBy !== "string" || !sortFields.includes(q.sortBy)))
      throw new BadRequestException("Ordenação inválida.");
    if (q.sortDirection !== undefined && !["asc", "desc"].includes(q.sortDirection))
      throw new BadRequestException("Direção inválida.");
    const sortValue =
      q.sortBy === "customerName"
        ? Prisma.sql`(SELECT c.name FROM customers c WHERE c."tenantId"=t.tenant_id AND c.id=t.data->>'customerId')`
        : q.sortBy === "integrationName"
          ? Prisma.sql`(SELECT i.data->>'name' FROM trixus_telemetry.integrations i WHERE i.tenant_id=t.tenant_id AND i.id=t.data->>'integrationId')`
          : q.sortBy
            ? Prisma.sql`data->>${q.sortBy}`
            : label;
    const sortDirection = q.sortDirection === "desc" ? Prisma.sql`DESC` : Prisma.sql`ASC`;

    return this.db.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw<Array<{ data: Record<string, unknown> }>>(
          kind === "integrations"
            ? Prisma.sql`SELECT t.data || jsonb_build_object('credentialConfigured',EXISTS(SELECT 1 FROM trixus_telemetry.integration_credentials x WHERE x.tenant_id=t.tenant_id AND x.integration_id=t.data->>'id')) data FROM ${table(kind)} t WHERE tenant_id=${c.tenantId} ${visible} ${status} ${category} ${customer} ${integration} ${severity} AND (strpos(${searchSqlText(label)},${term}) > 0 OR strpos(${searchSqlText(Prisma.sql`data->>'externalCode'`)},${term}) > 0) ORDER BY ${sortValue} ${sortDirection},data->>'id' LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`
            : Prisma.sql`SELECT t.data || jsonb_build_object('customerName',(SELECT c.name FROM customers c WHERE c."tenantId"=t.tenant_id AND c.id=t.data->>'customerId'),'integrationName',(SELECT i.data->>'name' FROM trixus_telemetry.integrations i WHERE i.tenant_id=t.tenant_id AND i.id=t.data->>'integrationId')) data FROM ${table(kind)} t WHERE tenant_id=${c.tenantId} ${visible} ${status} ${category} ${customer} ${integration} ${severity} AND (strpos(${searchSqlText(label)},${term}) > 0 OR strpos(${searchSqlText(Prisma.sql`data->>'externalCode'`)},${term}) > 0) ORDER BY ${sortValue} ${sortDirection},data->>'id' LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
        );
        const [count] = await tx.$queryRaw<Array<{ n: bigint }>>(
          Prisma.sql`SELECT count(*) n FROM ${table(kind)} WHERE tenant_id=${c.tenantId} ${visible} ${status} ${category} ${customer} ${integration} ${severity} AND (strpos(${searchSqlText(label)},${term}) > 0 OR strpos(${searchSqlText(Prisma.sql`data->>'externalCode'`)},${term}) > 0)`,
        );
        return { items: rows.map((r) => r.data), total: Number(count.n), page, pageSize };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
  async save(
    kind: ResourceKind,
    id: string | null,
    revision: number,
    input: Record<string, unknown>,
    c: AuthenticatedUser,
  ) {
    this.scope(c);
    integer(revision, 0, 2147483646);
    const value = validateResource(kind, input) as Record<string, unknown>;
    const photo = kind === "vehicles" ? (value.photo as Buffer | null | undefined) : undefined;
    delete value.photo;
    if (photo) {
      if (!this.scanner)
        throw new ServiceUnavailableException("A inspeção da foto está indisponível.");
      if ((await this.scanner.scan(photo)) !== "CLEAN")
        throw new ServiceUnavailableException("A inspeção da foto não foi concluída.");
    }
    const recordId = id ?? randomUUID();
    return this.db
      .$transaction(async (tx) => {
        const rows = id
          ? await tx.$queryRaw<Array<{ data: Record<string, unknown> }>>(
              Prisma.sql`SELECT data FROM ${table(kind)} WHERE tenant_id=${c.tenantId} AND data->>'id'=${id} FOR UPDATE`,
            )
          : [];
        const old = rows[0]?.data;
        if (id && (!old || old.deletedAt)) throw new NotFoundException("Registro não encontrado.");
        if ((old?.revision ?? 0) !== revision)
          throw new ConflictException("O registro mudou. Atualize antes de salvar.");
        const data: Record<string, unknown> = {
          ...value,
          id: recordId,
          tenantId: c.tenantId,
          revision: revision + 1,
          updatedAt: new Date().toISOString(),
        };
        if (kind === "integrations") {
          if (old && old.provider !== value.provider)
            throw new BadRequestException(
              "A plataforma de uma integração existente não pode ser alterada. Crie outra integração para usar um provedor diferente.",
            );
          data.connectionStatus =
            old?.connectionStatus === "not_implemented"
              ? value.connectionStatus
              : (old?.connectionStatus ?? value.connectionStatus);
          data.lastTestAt = old?.lastTestAt ?? null;
          data.lastSyncAt = old?.lastSyncAt ?? null;
        }
        if (kind === "vehicles") {
          data.integrationId =
            input.integrationId === undefined ? (old?.integrationId ?? null) : value.integrationId;
          data.externalId =
            input.externalId === undefined ? (old?.externalId ?? null) : value.externalId;
          data.driver = input.driver === undefined ? (old?.driver ?? "") : value.driver;
          data.tracker = input.tracker === undefined ? (old?.tracker ?? "") : value.tracker;
          data.hasPhoto = photo === undefined ? old?.hasPhoto === true : photo !== null;
          data.photoRevision = photo === undefined ? (old?.photoRevision ?? 0) : revision + 1;
          data.photoSha256 =
            photo === undefined
              ? (old?.photoSha256 ?? null)
              : photo
                ? createHash("sha256").update(photo).digest("hex")
                : null;
        }
        if (kind === "vehicles" && !old && (data.integrationId || data.externalId))
          throw new BadRequestException(
            "Os dados de origem são protegidos e não podem ser definidos no cadastro manual.",
          );
        if (kind === "vehicles" && Boolean(data.integrationId) !== Boolean(data.externalId))
          throw new BadRequestException("Vínculo de origem inválido.");
        if (kind !== "integrations" && (kind !== "vehicles" || data.integrationId)) {
          const [integration] = await tx.$queryRaw<Array<{ id: string }>>(
            Prisma.sql`SELECT id FROM trixus_telemetry.integrations WHERE tenant_id=${c.tenantId} AND id=${String(data.integrationId)} FOR KEY SHARE`,
          );
          if (!integration)
            throw new BadRequestException("Integração não disponível nesta empresa.");
          if (
            old &&
            (old.integrationId !== data.integrationId ||
              old.externalId !== data.externalId ||
              old.externalCode !== data.externalCode)
          )
            throw new BadRequestException(
              "A origem e o identificador externo não podem ser alterados.",
            );
        }
        if (
          kind === "vehicles" &&
          old &&
          (old.integrationId !== data.integrationId || old.externalId !== data.externalId)
        )
          throw new BadRequestException("Os dados de origem são protegidos.");
        if (kind === "vehicles") {
          const customer = await tx.customer.findFirst({
            where: {
              id: String(data.customerId),
              tenantId: c.tenantId,
              archivedAt: null,
              status: { not: "CANCELLED" },
            },
            select: { id: true },
          });
          if (!customer) throw new BadRequestException("Selecione um cliente ativo desta empresa.");
        }
        let changed: number;
        if (kind === "integrations")
          changed = old
            ? await tx.$executeRaw(
                Prisma.sql`UPDATE trixus_telemetry.integrations SET data=${JSON.stringify(data)}::jsonb WHERE tenant_id=${c.tenantId} AND id=${recordId}`,
              )
            : await tx.$executeRaw(
                Prisma.sql`INSERT INTO trixus_telemetry.integrations(tenant_id,id,data) VALUES(${c.tenantId},${recordId},${JSON.stringify(data)}::jsonb) ON CONFLICT DO NOTHING`,
              );
        else if (kind === "vehicles")
          changed = old
            ? await tx.$executeRaw(
                Prisma.sql`UPDATE trixus_telemetry.vehicle_bindings SET customer_id=${String(data.customerId)},data=${JSON.stringify(data)}::jsonb,photo=${photo === undefined ? Prisma.sql`photo` : photo} WHERE tenant_id=${c.tenantId} AND data->>'id'=${recordId}`,
              )
            : await tx.$executeRaw(
                Prisma.sql`INSERT INTO trixus_telemetry.vehicle_bindings(tenant_id,id,integration_id,external_id,customer_id,data,photo) VALUES(${c.tenantId},${recordId},${data.integrationId === null ? null : String(data.integrationId)},${data.externalId === null ? null : String(data.externalId)},${String(data.customerId)},${JSON.stringify(data)}::jsonb,${photo ?? null}) ON CONFLICT DO NOTHING`,
              );
        else
          changed = old
            ? await tx.$executeRaw(
                Prisma.sql`UPDATE trixus_telemetry.rules SET data=${JSON.stringify(data)}::jsonb WHERE tenant_id=${c.tenantId} AND data->>'id'=${recordId}`,
              )
            : await tx.$executeRaw(
                Prisma.sql`INSERT INTO trixus_telemetry.rules(tenant_id,integration_id,external_code,data) VALUES(${c.tenantId},${String(data.integrationId)},${String(data.externalCode)},${JSON.stringify(data)}::jsonb) ON CONFLICT DO NOTHING`,
              );
        if (changed !== 1)
          throw new ConflictException(
            "O identificador externo já está cadastrado nesta integração.",
          );
        await tx.$executeRaw(
          Prisma.sql`INSERT INTO trixus_telemetry.configuration_history(tenant_id,id,data) VALUES(${c.tenantId},${randomUUID()},${JSON.stringify({ kind, id: recordId, revision: revision + 1, actorMembershipId: c.membershipId, at: new Date().toISOString(), before: old ?? null, after: data })}::jsonb)`,
        );
        return data;
      })
      .catch((error: unknown) => {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          (error.code === "P2002" || (error.code === "P2010" && error.meta?.code === "23505"))
        )
          throw new ConflictException(
            "A placa ou o identificador já está cadastrado nesta integração.",
          );
        throw error;
      });
  }
  async deleteVehicle(id: string, revision: number, c: AuthenticatedUser) {
    this.scope(c);
    integer(revision, 1, 2147483646);
    return this.db.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<Array<{ data: Record<string, unknown> }>>(
        Prisma.sql`SELECT data FROM trixus_telemetry.vehicle_bindings WHERE tenant_id=${c.tenantId} AND id=${text(id)} FOR UPDATE`,
      );
      if (!row || row.data.deletedAt) throw new NotFoundException("Veículo não encontrado.");
      if (row.data.revision !== revision)
        throw new ConflictException("O registro mudou. Atualize antes de excluir.");
      const at = new Date().toISOString();
      const after = {
        ...row.data,
        active: false,
        deletedAt: at,
        updatedAt: at,
        revision: revision + 1,
      };
      await tx.$executeRaw(
        Prisma.sql`UPDATE trixus_telemetry.vehicle_bindings SET data=${JSON.stringify(after)}::jsonb WHERE tenant_id=${c.tenantId} AND id=${id}`,
      );
      await tx.$executeRaw(
        Prisma.sql`INSERT INTO trixus_telemetry.configuration_history(tenant_id,id,data) VALUES(${c.tenantId},${randomUUID()},${JSON.stringify({ kind: "vehicles", id, revision: revision + 1, action: "delete", actorMembershipId: c.membershipId, at, before: row.data, after })}::jsonb)`,
      );
      return { id, revision: revision + 1, deleted: true };
    });
  }
  async vehiclePhoto(id: string, c: AuthenticatedUser) {
    this.scope(c);
    const [row] = await this.db.$queryRaw<
      Array<{ photo: Uint8Array | null; checksum: string | null }>
    >(
      Prisma.sql`SELECT photo,data->>'photoSha256' checksum FROM trixus_telemetry.vehicle_bindings WHERE tenant_id=${c.tenantId} AND data->>'id'=${text(id)} AND data->>'deletedAt' IS NULL`,
    );
    if (!row?.photo) throw new NotFoundException("Foto não encontrada.");
    const bytes = Buffer.from(row.photo);
    if (createHash("sha256").update(bytes).digest("hex") !== row.checksum)
      throw new ServiceUnavailableException("Não foi possível conferir a foto do veículo.");
    return bytes;
  }
  async references(c: AuthenticatedUser, search = "") {
    this.scope(c);
    if (typeof search !== "string") throw new BadRequestException("Busca inválida.");
    const term = search.trim().slice(0, 100);
    const [customers, operators, integrations, vehicles, rules] = await Promise.all([
      this.db.customer.findMany({
        where: await foldedSearchWhere(
          this.db,
          "Customer",
          { tenantId: c.tenantId },
          {
            tenantId: c.tenantId,
            archivedAt: null,
            status: { not: "CANCELLED" },
            ...(term ? { name: { contains: term, mode: "insensitive" as const } } : {}),
          },
        ),
        select: { id: true, name: true },
        orderBy: { name: "asc" },
        take: 100,
      }),
      this.db.tenantMembership.findMany({
        where: {
          tenantId: c.tenantId,
          status: "ACTIVE",
          user: { status: "ACTIVE" },
          role: { active: true, key: { not: "customer_portal" } },
        },
        select: { id: true, presentationName: true },
        take: 100,
      }),
      this.db.$queryRaw<Array<{ data: Record<string, unknown> }>>(
        Prisma.sql`SELECT data FROM trixus_telemetry.integrations WHERE tenant_id=${c.tenantId} ORDER BY data->>'name' LIMIT 100`,
      ),
      this.db.$queryRaw<Array<{ data: Record<string, unknown> }>>(
        Prisma.sql`SELECT data FROM trixus_telemetry.vehicle_bindings WHERE tenant_id=${c.tenantId} AND data->>'deletedAt' IS NULL ORDER BY data->>'identification' LIMIT 100`,
      ),
      this.db.$queryRaw<Array<{ data: Record<string, unknown> }>>(
        Prisma.sql`SELECT data FROM trixus_telemetry.rules WHERE tenant_id=${c.tenantId} ORDER BY data->>'name' LIMIT 100`,
      ),
    ]);
    return {
      customers,
      operators: operators.map((m) => ({ id: m.id, name: m.presentationName })),
      integrations: integrations.map((r) => r.data),
      vehicles: vehicles.map((r) => r.data),
      rules: rules.map((r) => r.data),
      lookupLimit: 100,
    };
  }
  async lookup(
    kind: string,
    q: { search?: string; page?: string; selected?: string; integrationId?: string },
    c: AuthenticatedUser,
  ) {
    this.scope(c);
    for (const value of Object.values(q))
      if (value !== undefined && typeof value !== "string")
        throw new BadRequestException("Parâmetro de pesquisa inválido.");
    const page = integer(Number(q.page ?? 1), 1, 1000000),
      term =
        "%" +
        String(q.search ?? "")
          .replace(/[\\%_]/g, "\\$&")
          .slice(0, 100) +
        "%";
    let source: Prisma.Sql;
    if (kind === "customers")
      source = Prisma.sql`(SELECT c.id,c.name,null::text "externalId",null::text "externalCode",(SELECT count(*)::int FROM trixus_telemetry.vehicle_bindings v WHERE v.tenant_id=c."tenantId" AND v.customer_id=c.id AND v.data->>'deletedAt' IS NULL) "vehicleCount" FROM customers c WHERE c."tenantId"=${c.tenantId} AND c."archivedAt" IS NULL AND c.status<>'CANCELLED') refs`;
    else if (kind === "vehicle-customers")
      source = Prisma.sql`(SELECT c.id,c.name,null::text "externalId",null::text "externalCode",0::int "vehicleCount" FROM customers c WHERE c."tenantId"=${c.tenantId} AND ((c."archivedAt" IS NULL AND c.status<>'CANCELLED') OR EXISTS (SELECT 1 FROM trixus_telemetry.vehicle_bindings v WHERE v.tenant_id=c."tenantId" AND v.customer_id=c.id AND v.data->>'deletedAt' IS NULL))) refs`;
    else if (kind === "rule-categories")
      source = Prisma.sql`(SELECT DISTINCT data->>'category' id,data->>'category' name,null::text "externalId",null::text "externalCode",0::int "vehicleCount" FROM trixus_telemetry.rules WHERE tenant_id=${c.tenantId} AND coalesce(data->>'category','')<>'') refs`;
    else if (kind === "operators")
      source = Prisma.sql`(SELECT m.id,coalesce(m.presentation_name,u.name) name,null::text "externalId",null::text "externalCode",0::int "vehicleCount" FROM tenant_memberships m JOIN users u ON u.id=m."userId" JOIN roles r ON r.id=m."roleId" WHERE m."tenantId"=${c.tenantId} AND m.status='ACTIVE' AND u.status='ACTIVE' AND r.active=true AND r.key<>'customer_portal') refs`;
    else if (["integrations", "vehicles", "rules"].includes(kind))
      source = Prisma.sql`(SELECT data->>'id' id,CASE WHEN ${kind === "vehicles"} THEN data->>'identification' ELSE data->>'name' END name,data->>'externalId' "externalId",data->>'externalCode' "externalCode",0::int "vehicleCount" FROM ${table(kind as ResourceKind)} WHERE tenant_id=${c.tenantId} ${q.integrationId ? (kind === "vehicles" ? Prisma.sql`AND (data->>'integrationId'=${q.integrationId} OR data->>'integrationId' IS NULL)` : Prisma.sql`AND data->>'integrationId'=${q.integrationId}`) : Prisma.empty} ${kind !== "integrations" ? Prisma.sql`AND data->>'active'='true'` : Prisma.empty}) refs`;
    else throw new BadRequestException("Referência inválida.");
    return this.db.$transaction(
      async (tx) => {
        const items = await tx.$queryRaw<
          Array<{
            id: string;
            name: string;
            externalId: string | null;
            externalCode: string | null;
            vehicleCount: number;
          }>
        >(
          Prisma.sql`SELECT * FROM ${source} WHERE strpos(${searchSqlText(Prisma.sql`name`)},${normalizeSearchText(term.replace(/^%|%$/g, ""))}) > 0 ORDER BY name,id LIMIT 25 OFFSET ${(page - 1) * 25}`,
        );
        const [total] = await tx.$queryRaw<Array<{ n: bigint }>>(
          Prisma.sql`SELECT count(*) n FROM ${source} WHERE strpos(${searchSqlText(Prisma.sql`name`)},${normalizeSearchText(term.replace(/^%|%$/g, ""))}) > 0`,
        );
        const selected = q.selected
          ? await tx.$queryRaw<typeof items>(
              Prisma.sql`SELECT * FROM ${source} WHERE id=${q.selected}`,
            )
          : [];
        return { items, total: Number(total.n), page, pageSize: 25, selected: selected[0] ?? null };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
  async configuration(c: AuthenticatedUser) {
    this.scope(c);
    const rows = await this.db.$queryRaw<Array<{ revision: number; components: unknown }>>(
      Prisma.sql`SELECT revision,components FROM trixus_telemetry.dashboard_configurations WHERE tenant_id=${c.tenantId}`,
    );
    return rows[0] ?? { revision: 0, components: null };
  }
  async saveConfiguration(c: AuthenticatedUser, revision: number, input: unknown) {
    this.scope(c);
    integer(revision, 0, 2147483646);
    const components =
      input === null ? null : validateDashboardComponents(input, DASHBOARD_WIDGETS);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${"telemetry-dashboard:" + c.tenantId},0))::text`,
      );
      const n =
        revision === 0
          ? await tx.$executeRaw(
              Prisma.sql`INSERT INTO trixus_telemetry.dashboard_configurations(tenant_id,revision,components) VALUES(${c.tenantId},1,${JSON.stringify(components)}::jsonb) ON CONFLICT DO NOTHING`,
            )
          : await tx.$executeRaw(
              Prisma.sql`UPDATE trixus_telemetry.dashboard_configurations SET revision=revision+1,components=${JSON.stringify(components)}::jsonb WHERE tenant_id=${c.tenantId} AND revision=${revision}`,
            );
      if (n !== 1) throw new ConflictException("A configuração mudou. Atualize antes de salvar.");
      return { revision: revision + 1, components };
    });
  }
}
