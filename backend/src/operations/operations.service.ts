import {
  conversationQueueScope,
  type ConversationQueueTab,
} from "../conversations/conversation-queue-scope";
import { foldedSearchWhere } from "../common/search-where";
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
} from "@nestjs/common";
import {
  ConversationStatus,
  ConversationType,
  LeadStatus,
  MessagingConnectionStatus,
  MessageDirection,
  MessageType,
  Prisma,
  TicketStatus,
} from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import {
  canReadContactAdditionalFields,
  projectContactAdditionalFields,
} from "../auth/contact-additional-fields-access";
import {
  closedConversationWhere,
  conversationMetricScope,
  OperationsMetricsService,
} from "./operations-metrics.service";
import { historyContactFiltersWhere } from "../conversations/contact-list-filter-predicate";
import { conversationVisibilityWhere } from "../conversations/conversation-visibility";

type OperationalQuery = {
  contactFilters?: string;
  period?:
    | "today"
    | "yesterday"
    | "week"
    | "previous_week"
    | "month"
    | "previous_month"
    | "year"
    | "previous_year"
    | "7d"
    | "30d"
    | "custom";
  start?: string;
  end?: string;
  q?: string;
  conversationType?: "all" | "contacts" | "groups";
  departmentId?: string;
  assignedMembershipId?: string;
  closedByMembershipId?: string;
  includeClosedByOptions?: boolean;
  status?: string;
  customerId?: string;
  connectionId?: string;
  contactId?: string;
  conversationId?: string;
  page?: number;
  pageSize?: number;
  format?: "csv" | "xlsx" | "pdf";
};

const conversationInclude = {
  contact: {
    include: {
      customer: { select: { id: true, name: true, color: true } },
      customFieldValues: {
        where: { field: { archivedAt: null } },
        include: { field: true },
      },
    },
  },
  department: true,
  assignedMembership: { include: { user: { select: { id: true, email: true } } } },
  connection: true,
} satisfies Prisma.ConversationInclude;

const historyConversationInclude = {
  ...conversationInclude,
  messages: {
    where: {
      direction: MessageDirection.SYSTEM,
      type: MessageType.SYSTEM,
      OR: [
        { content: { startsWith: "Conversa encerrada" } },
        { content: { startsWith: "Atendimento encerrado" } },
      ],
    },
    include: {
      authorMembership: {
        include: { user: { select: { id: true, email: true } } },
      },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 1,
  },
} satisfies Prisma.ConversationInclude;

@Injectable()
export class OperationsService {
  private readonly logger = new Logger(OperationsService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(OperationsMetricsService) private readonly metrics: OperationsMetricsService,
  ) {}

  async dashboardConfiguration(current: AuthenticatedUser) {
    const rows = await this.prisma.$queryRaw<Array<{ configuration: unknown; updatedAt: Date }>>(
      Prisma.sql`SELECT "configuration", "updatedAt"
        FROM "tenant_dashboard_configurations"
        WHERE "tenantId" = ${current.tenantId}
        LIMIT 1`,
    );
    return rows[0]
      ? { configuration: rows[0].configuration, updatedAt: rows[0].updatedAt }
      : { configuration: null, updatedAt: null };
  }

  async updateDashboardConfiguration(current: AuthenticatedUser, value: unknown) {
    const configuration = validateDashboardConfiguration(value);
    const serialized = JSON.stringify(configuration);
    const rows = await this.prisma.$queryRaw<Array<{ configuration: unknown; updatedAt: Date }>>(
      Prisma.sql`INSERT INTO "tenant_dashboard_configurations" ("tenantId", "configuration", "updatedAt")
        VALUES (${current.tenantId}, ${serialized}::jsonb, NOW())
        ON CONFLICT ("tenantId") DO UPDATE
        SET "configuration" = EXCLUDED."configuration", "updatedAt" = NOW()
        RETURNING "configuration", "updatedAt"`,
    );
    return {
      configuration: rows[0]?.configuration ?? configuration,
      updatedAt: rows[0]?.updatedAt,
    };
  }

  async dashboard(current: AuthenticatedUser, query: OperationalQuery) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: current.tenantId },
      select: { timezone: true },
    });
    const range = periodRange(query, "today", tenant?.timezone);
    const previous = previousRange(range);
    const scopedQuery = {
      ...query,
      conversationAccess: conversationVisibilityWhere(current),
      allowedConnectionIds:
        current.roleKey === "tenant_admin" ? undefined : (current.connectionIds ?? []),
      allowedDepartmentIds:
        current.roleKey === "tenant_admin" || current.chatDepartmentIds === null
          ? undefined
          : (current.chatDepartmentIds ?? []),
    };
    this.logger.log({
      event: "operations.dashboard.query",
      tenantId: current.tenantId,
      period: query.period ?? "today",
    });
    const [now, before, charts, recent] = await Promise.all([
      this.metrics.snapshot(current.tenantId, range, scopedQuery),
      this.metrics.snapshot(current.tenantId, previous, scopedQuery),
      this.metrics.chartData(
        current.tenantId,
        range,
        scopedQuery,
        tenant?.timezone ?? "America/Sao_Paulo",
      ),
      this.recentConversations(current.tenantId, conversationVisibilityWhere(current), current),
    ]);
    return {
      range: serializeRange(range),
      kpis: withComparison(now, before),
      charts,
      recent,
      semantics: this.metrics.semantics(),
    };
  }

  async dashboardDrillDown(
    current: AuthenticatedUser,
    query: OperationalQuery & { groupBy: string; segment: string },
  ) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: current.tenantId },
      select: { timezone: true },
    });
    const range = periodRange(query, "today", tenant?.timezone);
    const scope = conversationMetricScope(current.tenantId, {
      ...query,
      conversationAccess: conversationVisibilityWhere(current),
      allowedConnectionIds:
        current.roleKey === "tenant_admin" ? undefined : (current.connectionIds ?? []),
      allowedDepartmentIds:
        current.roleKey === "tenant_admin" || current.chatDepartmentIds === null
          ? undefined
          : (current.chatDepartmentIds ?? []),
    });
    const value = query.segment === "__none__" ? null : query.segment;
    let segment: Prisma.ConversationWhereInput;
    let period: Prisma.ConversationWhereInput = { createdAt: { gte: range.start, lt: range.end } };
    switch (query.groupBy) {
      case "queue": {
        if (query.segment === "fechadas") {
          segment = { status: ConversationStatus.FECHADA };
          period = closedConversationWhere(current.tenantId, range);
        } else {
          if (!["ativas", "standby", "fila", "leads"].includes(query.segment))
            throw new BadRequestException("Fila inválida.");
          segment = conversationQueueScope(query.segment as ConversationQueueTab);
          period = {};
        }
        break;
      }
      case "status": {
        const status = parseConversationStatus(query.segment);
        if (!status) throw new BadRequestException("Situação inválida.");
        segment = { status };
        if (status === ConversationStatus.FECHADA)
          period = closedConversationWhere(current.tenantId, range);
        if (status === ConversationStatus.EM_ANDAMENTO) period = {};
        break;
      }
      case "department":
        segment = { departmentId: value };
        break;
      case "agent":
        segment = { assignedMembershipId: value };
        break;
      case "connection":
        segment = { connectionId: value };
        break;
      case "customer":
        segment = { contact: { customerId: value } };
        break;
      case "tag":
        segment = {
          contact: { tags: { some: { tagId: query.segment, tag: { archivedAt: null } } } },
        };
        break;
      case "conversationContact":
        segment = {
          contactId: query.segment,
          conversationType: ConversationType.DIRECT,
          isGroup: false,
          contact: { archivedAt: null },
        };
        break;
      default:
        throw new BadRequestException("Detalhamento indisponível.");
    }
    const where: Prisma.ConversationWhereInput = {
      AND: [scope, period, segment, { archivedAt: null }],
    };
    const page = query.page ?? 1,
      pageSize = Math.min(query.pageSize ?? 25, 100);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.conversation.findMany({
        where,
        include: historyConversationInclude,
        orderBy: [{ protocol: { sort: "asc", nulls: "last" } }, { id: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.conversation.count({ where }),
    ]);
    return {
      items: items.map((item) => serializeHistoryConversation(item, current)),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async dashboardComponentData(
    current: AuthenticatedUser,
    query: OperationalQuery & { groupBy: string },
  ) {
    if (query.groupBy === "ticketRequesterContact") {
      throw new BadRequestException(
        "Agrupamento descontinuado. Utilize o Ranking de Contatos por conversas.",
      );
    }
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: current.tenantId },
      select: { timezone: true },
    });
    const range = periodRange(query, "today", tenant?.timezone);
    const allowedConnectionIds =
      current.roleKey === "tenant_admin" ? undefined : (current.connectionIds ?? []);
    const groupBy = query.groupBy;

    if (groupBy === "conversationContact") {
      if (query.conversationType === "groups") return { items: [] };
      const accessFilters: Prisma.ConversationWhereInput[] = [
        conversationVisibilityWhere(current),
        ...(allowedConnectionIds ? [{ connectionId: { in: allowedConnectionIds } }] : []),
        ...(current.roleKey !== "tenant_admin" && current.chatDepartmentIds !== null
          ? [{ departmentId: { in: current.chatDepartmentIds ?? [] } }]
          : []),
      ];
      const where: Prisma.ConversationWhereInput = {
        tenantId: current.tenantId,
        archivedAt: null,
        createdAt: { gte: range.start, lt: range.end },
        conversationType: ConversationType.DIRECT,
        isGroup: false,
        AND: accessFilters,
        contact: {
          is: {
            tenantId: current.tenantId,
            archivedAt: null,
            ...(query.customerId ? { customerId: query.customerId } : {}),
          },
        },
        ...(query.contactId ? { contactId: query.contactId } : {}),
        ...(query.connectionId ? { connectionId: query.connectionId } : {}),
        ...(query.departmentId ? { departmentId: query.departmentId } : {}),
        ...(query.assignedMembershipId ? { assignedMembershipId: query.assignedMembershipId } : {}),
        ...(query.conversationId ? { id: query.conversationId } : {}),
      };
      const q = query.q?.trim();
      if (q)
        where.OR = [
          { protocol: { contains: q, mode: "insensitive" } },
          { contact: { name: { contains: q, mode: "insensitive" } } },
        ];
      const rows = await this.prisma.conversation.groupBy({
        by: ["contactId"],
        where: await foldedSearchWhere(
          this.prisma,
          "Conversation",
          { tenantId: current.tenantId },
          where,
        ),
        _count: { _all: true },
        orderBy: [{ _count: { contactId: "desc" } }, { contactId: "asc" }],
        take: 20,
      });
      const contacts = await this.prisma.contact.findMany({
        where: {
          tenantId: current.tenantId,
          archivedAt: null,
          id: { in: rows.map((row) => row.contactId) },
        },
        select: { id: true, name: true, customerId: true, customerDepartmentId: true },
      });
      const customerIds = [
        ...new Set(contacts.flatMap((contact) => (contact.customerId ? [contact.customerId] : []))),
      ];
      const customers = customerIds.length
        ? await this.prisma.customer.findMany({
            where: { tenantId: current.tenantId, id: { in: customerIds } },
            select: { id: true, name: true },
          })
        : [];
      const customerNames = new Map(customers.map((customer) => [customer.id, customer.name]));
      const departmentLinks = contacts.flatMap((contact) =>
        contact.customerId && contact.customerDepartmentId
          ? [{ id: contact.customerDepartmentId, customerId: contact.customerId }]
          : [],
      );
      const departments = departmentLinks.length
        ? await this.prisma.customerDepartment.findMany({
            where: { tenantId: current.tenantId, OR: departmentLinks },
            select: { id: true, customerId: true, name: true },
          })
        : [];
      const departmentNames = new Map(
        departments.map((department) => [
          `${department.customerId}:${department.id}`,
          department.name,
        ]),
      );
      const contactsById = new Map(contacts.map((contact) => [contact.id, contact]));
      return {
        items: rows.flatMap((row) => {
          const contact = contactsById.get(row.contactId);
          return contact?.name
            ? [
                {
                  id: contact.id,
                  nome: contact.name,
                  cliente: contact.customerId
                    ? (customerNames.get(contact.customerId) ?? null)
                    : null,
                  departamento:
                    contact.customerId && contact.customerDepartmentId
                      ? (departmentNames.get(
                          `${contact.customerId}:${contact.customerDepartmentId}`,
                        ) ?? null)
                      : null,
                  total: row._count._all,
                },
              ]
            : [];
        }),
      };
    }

    const contactWhere: Prisma.ContactWhereInput = {
      tenantId: current.tenantId,
      archivedAt: null,
      createdAt: { gte: range.start, lt: range.end },
      ...(query.customerId ? { customerId: query.customerId } : {}),
      ...(query.connectionId ? { instanceIds: { has: query.connectionId } } : {}),
      ...(allowedConnectionIds ? { instanceIds: { hasSome: allowedConnectionIds } } : {}),
    };
    if (groupBy.startsWith("custom:")) {
      if (!canReadContactAdditionalFields(current)) {
        throw new ForbiddenException("Sem permissão para consultar campos adicionais.");
      }
      const fieldId = groupBy.slice("custom:".length);
      const field = await this.prisma.contactCustomField.findFirst({
        where: { id: fieldId, tenantId: current.tenantId, table: "CONTACTS", archivedAt: null },
        select: { id: true },
      });
      if (!field) throw new BadRequestException("Campo personalizado inválido.");
      const [rows, contactsWithoutValue] = await Promise.all([
        this.prisma.contactCustomFieldValue.groupBy({
          by: ["value"],
          where: { tenantId: current.tenantId, fieldId, contact: contactWhere },
          _count: { _all: true },
          orderBy: { _count: { value: "desc" } },
          take: 20,
        }),
        this.prisma.contact.count({
          where: { ...contactWhere, customFieldValues: { none: { fieldId } } },
        }),
      ]);
      const items = rows.map((row) => ({
        nome: row.value?.trim() || "Não informado",
        total: row._count._all,
      }));
      if (contactsWithoutValue > 0) {
        const empty = items.find((item) => item.nome === "Não informado");
        if (empty) empty.total += contactsWithoutValue;
        else items.push({ nome: "Não informado", total: contactsWithoutValue });
      }
      return {
        items,
      };
    }

    if (groupBy === "companyRole") {
      const rows = await this.prisma.contact.groupBy({
        by: ["companyRole"],
        where: contactWhere,
        _count: { _all: true },
        orderBy: { _count: { companyRole: "desc" } },
        take: 20,
      });
      const labels: Record<string, string> = {
        DECISOR: "Decisor",
        INFLUENCIADOR: "Influenciador",
        OPERACIONAL: "Operacional",
        OUTRO: "Outro",
      };
      return {
        items: rows.map((row) => ({
          nome: row.companyRole ? (labels[row.companyRole] ?? row.companyRole) : "Não informado",
          total: row._count._all,
        })),
      };
    }

    if (groupBy === "instance") {
      const rows = await this.prisma.contact.groupBy({
        by: ["instance"],
        where: contactWhere,
        _count: { _all: true },
        orderBy: { _count: { instance: "desc" } },
        take: 20,
      });
      return {
        items: rows.map((row) => ({
          nome: row.instance?.trim() || "Sem instância",
          total: row._count._all,
        })),
      };
    }

    if (groupBy === "department") {
      const [customerRows, legacyRows] = await Promise.all([
        this.prisma.contact.groupBy({
          by: ["customerDepartmentId"],
          where: { ...contactWhere, customerDepartmentId: { not: null } },
          _count: { _all: true },
          orderBy: { _count: { customerDepartmentId: "desc" } },
          take: 20,
        }),
        this.prisma.contact.groupBy({
          by: ["contactDepartmentId"],
          where: { ...contactWhere, customerDepartmentId: null },
          _count: { _all: true },
          orderBy: { _count: { contactDepartmentId: "desc" } },
          take: 20,
        }),
      ]);
      const customerIds = customerRows.flatMap((row) =>
        row.customerDepartmentId ? [row.customerDepartmentId] : [],
      );
      const legacyIds = legacyRows.flatMap((row) =>
        row.contactDepartmentId ? [row.contactDepartmentId] : [],
      );
      const [customerDepartments, legacyDepartments] = await Promise.all([
        this.prisma.customerDepartment.findMany({
          where: { tenantId: current.tenantId, id: { in: customerIds } },
          select: { id: true, name: true },
        }),
        this.prisma.contactDepartment.findMany({
          where: { tenantId: current.tenantId, id: { in: legacyIds } },
          select: { id: true, name: true, color: true },
        }),
      ]);
      const customerById = new Map(customerDepartments.map((item) => [item.id, item]));
      const legacyById = new Map(legacyDepartments.map((item) => [item.id, item]));
      return {
        items: [
          ...customerRows.map((row) => ({
            nome: row.customerDepartmentId
              ? (customerById.get(row.customerDepartmentId)?.name ?? "Sem departamento")
              : "Sem departamento",
            total: row._count._all,
            cor: "#64748b",
          })),
          ...legacyRows.map((row) => {
            const department = row.contactDepartmentId
              ? legacyById.get(row.contactDepartmentId)
              : undefined;
            return {
              nome: department?.name ?? "Sem departamento",
              total: row._count._all,
              cor: department?.color ?? "#64748b",
            };
          }),
        ]
          .sort((left, right) => right.total - left.total)
          .slice(0, 20),
      };
    }

    const relationConfig = {
      customer: {
        field: "customerId",
        load: (ids: string[]) =>
          this.prisma.customer.findMany({
            where: { tenantId: current.tenantId, id: { in: ids } },
            select: { id: true, name: true, color: true },
          }),
        empty: "Sem empresa",
      },
      profile: {
        field: "contactProfileId",
        load: (ids: string[]) =>
          this.prisma.contactProfile.findMany({
            where: { tenantId: current.tenantId, id: { in: ids } },
            select: { id: true, name: true, color: true },
          }),
        empty: "Sem perfil",
      },
    } as const;
    const relation = relationConfig[groupBy as keyof typeof relationConfig];
    if (!relation) throw new BadRequestException("Agrupamento de contatos inválido.");

    const rows = await this.prisma.contact.groupBy({
      by: [relation.field],
      where: contactWhere,
      _count: { _all: true },
      orderBy: { _count: { [relation.field]: "desc" } },
      take: 20,
    });
    const ids = rows.flatMap((row) => {
      const id = row[relation.field];
      return typeof id === "string" ? [id] : [];
    });
    const catalog = await relation.load(ids);
    const catalogById = new Map(catalog.map((item) => [item.id, item]));
    return {
      items: rows.map((row) => {
        const id = row[relation.field];
        const item = typeof id === "string" ? catalogById.get(id) : undefined;
        return {
          nome: item?.name ?? relation.empty,
          total: row._count._all,
          cor: item?.color ?? "#64748b",
        };
      }),
    };
  }

  async history(current: AuthenticatedUser, query: OperationalQuery) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: current.tenantId },
      select: { timezone: true },
    });
    const range = periodRange(query, "30d", tenant?.timezone ?? "America/Sao_Paulo");
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const baseWhere: Prisma.ConversationWhereInput = {
      AND: [
        await foldedSearchWhere(
          this.prisma,
          "Conversation",
          { tenantId: current.tenantId },
          conversationWhere(current.tenantId, query, range),
        ),
        conversationVisibilityWhere(current),
        ...(query.contactFilters
          ? [await historyContactFiltersWhere(this.prisma, current, query.contactFilters)]
          : []),
      ],
    };
    let closedByOptions: Array<{ membershipId: string; name: string }> = [];
    let matchingClosureIds: string[] | undefined;
    if (query.includeClosedByOptions || query.closedByMembershipId) {
      // Resolve closure authors only for conversations already visible to this user.
      const candidates = await this.prisma.conversation.findMany({
        where: baseWhere,
        select: { id: true },
      });
      const ids = candidates.map((conversation) => conversation.id);
      const closures = ids.length
        ? await this.prisma.$queryRaw<
            Array<{ conversationId: string; authorMembershipId: string | null }>
          >(
            Prisma.sql`
              SELECT DISTINCT ON (m."conversationId") m."conversationId", m."authorMembershipId"
              FROM "messages" m
              WHERE m."tenantId" = ${current.tenantId}
                AND m."conversationId" = ANY(${ids}::text[])
                AND m.direction = 'SYSTEM' AND m.type = 'SYSTEM'
                AND (m.content LIKE 'Conversa encerrada%' OR m.content LIKE 'Atendimento encerrado%')
              ORDER BY m."conversationId", m."createdAt" DESC, m.id DESC
            `,
          )
        : [];
      if (query.closedByMembershipId) {
        matchingClosureIds = closures
          .filter((closure) => closure.authorMembershipId === query.closedByMembershipId)
          .map((closure) => closure.conversationId);
      }
      if (query.includeClosedByOptions) {
        const authorIds = [
          ...new Set(
            closures.flatMap((closure) =>
              closure.authorMembershipId ? [closure.authorMembershipId] : [],
            ),
          ),
        ];
        const memberships = authorIds.length
          ? await this.prisma.tenantMembership.findMany({
              where: {
                tenantId: current.tenantId,
                id: { in: authorIds },
              },
              select: { id: true, presentationName: true },
            })
          : [];
        closedByOptions = memberships
          .map((membership) => ({
            membershipId: membership.id,
            name: membership.presentationName?.trim() || "Atendente",
          }))
          .sort(
            (a, b) =>
              a.name.localeCompare(b.name, "pt-BR") || a.membershipId.localeCompare(b.membershipId),
          );
      }
    }
    const where: Prisma.ConversationWhereInput = matchingClosureIds
      ? { AND: [baseWhere, { id: { in: matchingClosureIds } }] }
      : baseWhere;
    const [items, total] = await this.prisma.$transaction([
      this.prisma.conversation.findMany({
        where,
        include: historyConversationInclude,
        orderBy: [{ lastMessageAt: "desc" }, { updatedAt: "desc" }],
        skip: Number((page - 1) * pageSize),
        take: Number(pageSize),
      }),
      this.prisma.conversation.count({ where }),
    ]);
    this.logger.log({
      event: "operations.history.query",
      tenantId: current.tenantId,
      resultCount: items.length,
      page,
      pageSize,
    });
    return {
      items: items.map((conversation) => serializeHistoryConversation(conversation, current)),
      closedByOptions,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async timeline(current: AuthenticatedUser, conversationId: string) {
    const conversation = await this.prisma.conversation.findFirstOrThrow({
      where: {
        AND: [
          { id: conversationId, tenantId: current.tenantId },
          conversationVisibilityWhere(current),
        ],
      },
      include: conversationInclude,
    });
    const [lead, messages, tickets] = await Promise.all([
      this.prisma.lead.findFirst({ where: { tenantId: current.tenantId, conversationId } }),
      this.prisma.message.findMany({
        where: { tenantId: current.tenantId, conversationId },
        include: {
          authorMembership: { include: { user: { select: { email: true } } } },
        },
        orderBy: { createdAt: "asc" },
      }),
      this.prisma.ticket.findMany({
        where: { tenantId: current.tenantId, conversationId },
        include: { createdByMembership: true },
        orderBy: { createdAt: "asc" },
      }),
    ]);
    const closureMessage = [...messages]
      .reverse()
      .find(
        (message) =>
          message.direction === MessageDirection.SYSTEM &&
          message.type === MessageType.SYSTEM &&
          (message.content?.startsWith("Conversa encerrada") ||
            message.content?.startsWith("Atendimento encerrado")),
      );
    const events = [
      {
        at: conversation.createdAt,
        event: "conversation.created",
        origin: "system",
        user: null,
        description: "Conversa criada",
      },
      ...(lead
        ? [
            {
              at: lead.createdAt,
              event: "lead.created",
              origin: lead.source.toLowerCase(),
              user: null,
              description: "Lead criado",
            },
          ]
        : []),
      ...messages.map((message) => ({
        at: message.createdAt,
        event:
          message.direction === MessageDirection.SYSTEM
            ? "conversation.event"
            : message.direction === MessageDirection.INBOUND
              ? "message.inbound"
              : "message.outbound",
        origin: message.direction.toLowerCase(),
        user: message.authorMembership?.presentationName ?? message.participantName ?? null,
        description:
          message.direction === MessageDirection.SYSTEM
            ? (message.content ?? "")
            : "Mensagem registrada",
      })),
      ...tickets.map((ticket) => ({
        at: ticket.createdAt,
        event: "ticket.created",
        origin: "ticket",
        user: ticket.createdByMembership?.presentationName ?? ticket.createdByNameSnapshot ?? null,
        description: `Chamado ${ticket.protocol} criado`,
      })),
      ...(conversation.closedAt
        ? [
            {
              at: conversation.closedAt,
              event: "conversation.closed",
              origin: "system",
              user:
                closureMessage?.authorMembership?.presentationName ??
                closureMessage?.participantName ??
                conversation.assignedMembership?.presentationName ??
                conversation.assignedMembershipNameSnapshot ??
                null,
              description: "Conversa encerrada",
            },
          ]
        : []),
    ].sort((a, b) => a.at.getTime() - b.at.getTime());
    return {
      conversation: serializeConversation(conversation, current),
      items: events.map((item) => ({ ...item, at: item.at.toISOString() })),
    };
  }

  async report(current: AuthenticatedUser, query: OperationalQuery) {
    const scopedQuery = {
      ...query,
      allowedConnectionIds:
        current.roleKey === "tenant_admin" ? undefined : (current.connectionIds ?? []),
      allowedDepartmentIds:
        current.roleKey === "tenant_admin" || current.chatDepartmentIds === null
          ? undefined
          : (current.chatDepartmentIds ?? []),
    };
    const range = periodRange(query, "30d");
    const [snapshot, charts, conversations] = await Promise.all([
      this.metrics.snapshot(current.tenantId, range, scopedQuery),
      this.metrics.chartData(current.tenantId, range, scopedQuery),
      this.history(current, { ...query, pageSize: query.pageSize ?? 50 }),
    ]);
    this.logger.log({
      event: "operations.report.query",
      tenantId: current.tenantId,
      total: conversations.total,
    });
    return {
      range: serializeRange(range),
      kpis: snapshot,
      charts,
      conversations,
      semantics: this.metrics.semantics(),
    };
  }

  async exportReport(current: AuthenticatedUser, query: OperationalQuery) {
    const report = await this.report(current, { ...query, pageSize: 100 });
    const rows = report.conversations.items.map((item) => ({
      protocolo: item.protocolo ?? "",
      contato: item.contact?.nome ?? "",
      cliente: item.contact?.customer?.nome ?? "",
      departamento: item.department?.nome ?? "",
      atendente: item.agent?.nome ?? "",
      status: item.status,
      criadoEm: item.created_at,
      ultimaMensagemEm: item.last_message_at,
    }));
    const format = query.format ?? "csv";
    if (format === "pdf") {
      return {
        body: pdf(rows),
        contentType: "application/pdf",
        filename: "trixus-atendimento.pdf",
      };
    }
    if (format === "xlsx") {
      return {
        body: xlsx(rows),
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        filename: "trixus-atendimento.xlsx",
      };
    }
    return {
      body: csv(rows),
      contentType: "text/csv; charset=utf-8",
      filename: "trixus-atendimento.csv",
    };
  }

  async queues(current: AuthenticatedUser, query: OperationalQuery) {
    const range = periodRange(query, "30d");
    const departments = await this.prisma.department.findMany({
      where: { tenantId: current.tenantId, active: true },
      include: {
        members: { include: { membership: { include: { user: true } } } },
      },
      orderBy: { name: "asc" },
    });
    const result = await Promise.all(
      departments.map(async (department) => {
        const [leadCount, activeCount, closedCount, transferCount, closedRows] = await Promise.all([
          this.prisma.lead.count({
            where: {
              tenantId: current.tenantId,
              departmentId: department.id,
              status: { in: [LeadStatus.NEW, LeadStatus.QUEUED, LeadStatus.ASSIGNED] },
              conversation: {
                archivedAt: null,
                OR: [{ status: { not: ConversationStatus.FECHADA } }, { closedAt: null }],
              },
            },
          }),
          this.prisma.conversation.count({
            where: {
              tenantId: current.tenantId,
              departmentId: department.id,
              status: { in: [ConversationStatus.ABERTA, ConversationStatus.EM_ANDAMENTO] },
              archivedAt: null,
            },
          }),
          this.prisma.conversation.count({
            where: {
              ...closedConversationWhere(current.tenantId, range),
              departmentId: department.id,
            },
          }),
          this.prisma.message.count({
            where: {
              tenantId: current.tenantId,
              direction: MessageDirection.SYSTEM,
              createdAt: { gte: range.start, lt: range.end },
              content: { contains: "transfer", mode: "insensitive" },
              conversation: { departmentId: department.id },
            },
          }),
          this.prisma.conversation.findMany({
            where: {
              ...closedConversationWhere(current.tenantId, range),
              departmentId: department.id,
            },
            select: { createdAt: true, closedAt: true },
          }),
        ]);
        const capacity = Math.max(1, department.members.length * 5);
        const tempoMedioMinutos = averageMinutes(
          closedRows
            .map((row) => (row.closedAt ? row.closedAt.getTime() - row.createdAt.getTime() : null))
            .filter((value): value is number => value !== null && value >= 0),
        );
        return {
          id: department.id,
          nome: department.name,
          cor: department.color,
          prioridade: leadCount > capacity ? "alta" : leadCount > 0 ? "normal" : "baixa",
          quantidade: leadCount + activeCount,
          leads: leadCount,
          conversasAtivas: activeCount,
          conversasEncerradas: closedCount,
          transferencias: transferCount,
          atendentes: department.members.length,
          capacidade: capacity,
          sla: percentage(Math.max(0, capacity - leadCount), capacity),
          tempoMedioMinutos,
        };
      }),
    );
    return { items: result };
  }

  private async snapshot(tenantId: string, range: { start: Date; end: Date }) {
    const [
      abertas,
      encerradas,
      aguardando,
      emAtendimento,
      novosLeads,
      leadsConvertidos,
      leadsPerdidos,
      mensagensEnviadas,
      mensagensRecebidas,
      chamadosCriados,
      chamadosResolvidos,
      clientesAtivos,
      contatosAtivos,
      departamentosAtivos,
      instanciasConectadas,
      firstResponseRows,
      attendanceRows,
    ] = await this.prisma.$transaction([
      this.prisma.conversation.count({
        where: { tenantId, status: ConversationStatus.ABERTA, archivedAt: null },
      }),
      this.prisma.conversation.count({
        where: {
          tenantId,
          status: ConversationStatus.FECHADA,
          closedAt: { gte: range.start, lt: range.end },
        },
      }),
      this.prisma.conversation.count({
        where: { tenantId, status: ConversationStatus.AGUARDANDO, archivedAt: null },
      }),
      this.prisma.conversation.count({
        where: { tenantId, status: ConversationStatus.EM_ANDAMENTO, archivedAt: null },
      }),
      this.prisma.lead.count({
        where: { tenantId, createdAt: { gte: range.start, lt: range.end } },
      }),
      this.prisma.lead.count({
        where: {
          tenantId,
          status: LeadStatus.CONVERTED,
          updatedAt: { gte: range.start, lt: range.end },
        },
      }),
      this.prisma.lead.count({
        where: {
          tenantId,
          status: LeadStatus.DISCARDED,
          updatedAt: { gte: range.start, lt: range.end },
        },
      }),
      this.prisma.message.count({
        where: {
          tenantId,
          direction: MessageDirection.OUTBOUND,
          createdAt: { gte: range.start, lt: range.end },
        },
      }),
      this.prisma.message.count({
        where: {
          tenantId,
          direction: MessageDirection.INBOUND,
          createdAt: { gte: range.start, lt: range.end },
        },
      }),
      this.prisma.ticket.count({
        where: { tenantId, createdAt: { gte: range.start, lt: range.end }, archivedAt: null },
      }),
      this.prisma.ticket.count({
        where: {
          tenantId,
          status: { in: [TicketStatus.RESOLVIDO, TicketStatus.FECHADO] },
          updatedAt: { gte: range.start, lt: range.end },
          archivedAt: null,
        },
      }),
      this.prisma.customer.count({ where: { tenantId, archivedAt: null } }),
      this.prisma.contact.count({ where: { tenantId, archivedAt: null } }),
      this.prisma.department.count({ where: { tenantId, active: true } }),
      this.prisma.messagingConnection.count({
        where: { tenantId, status: MessagingConnectionStatus.CONNECTED, archivedAt: null },
      }),
      this.prisma.conversation.findMany({
        where: { tenantId, createdAt: { gte: range.start, lt: range.end }, archivedAt: null },
        select: {
          createdAt: true,
          messages: {
            where: { direction: MessageDirection.OUTBOUND },
            orderBy: { createdAt: "asc" },
            take: 1,
            select: { createdAt: true },
          },
        },
      }),
      this.prisma.conversation.findMany({
        where: {
          tenantId,
          status: ConversationStatus.FECHADA,
          createdAt: { gte: range.start, lt: range.end },
          closedAt: { not: null },
          archivedAt: null,
        },
        select: { createdAt: true, closedAt: true },
      }),
    ]);
    const tempoMedioPrimeiraRespostaMin = averageMinutes(
      firstResponseRows
        .map((row) =>
          row.messages[0] ? row.messages[0].createdAt.getTime() - row.createdAt.getTime() : null,
        )
        .filter((value): value is number => value !== null && value >= 0),
    );
    const tempoMedioEncerramentoMin = averageMinutes(
      attendanceRows
        .map((row) => (row.closedAt ? row.closedAt.getTime() - row.createdAt.getTime() : null))
        .filter((value): value is number => value !== null && value >= 0),
    );
    return {
      conversasAbertas: abertas,
      conversasEncerradas: encerradas,
      conversasAguardando: aguardando,
      conversasEmAtendimento: emAtendimento,
      novosLeads,
      leadsConvertidos,
      leadsPerdidos,
      tempoMedioPrimeiraRespostaMin,
      tempoMedioAtendimentoMin: tempoMedioEncerramentoMin,
      tempoMedioEncerramentoMin,
      sla: percentage(encerradas, encerradas + aguardando + abertas),
      mensagensEnviadas,
      mensagensRecebidas,
      chamadosCriados,
      chamadosResolvidos,
      clientesAtivos,
      contatosAtivos,
      atendentesOcupados: emAtendimento,
      departamentosAtivos,
      instanciasConectadas,
    };
  }

  private async chartData(tenantId: string, range: { start: Date; end: Date }) {
    const [byDepartment, byAgent, byCustomer, byConnection] = await Promise.all([
      this.prisma.conversation.groupBy({
        by: ["departmentId"],
        where: { tenantId, createdAt: { gte: range.start, lt: range.end } },
        _count: { _all: true },
      }),
      this.prisma.conversation.groupBy({
        by: ["assignedMembershipId"],
        where: { tenantId, createdAt: { gte: range.start, lt: range.end } },
        _count: { _all: true },
      }),
      this.prisma.conversation.findMany({
        where: { tenantId, createdAt: { gte: range.start, lt: range.end } },
        select: {
          contact: { select: { customer: { select: { id: true, name: true, color: true } } } },
        },
      }),
      this.prisma.conversation.groupBy({
        by: ["connectionId"],
        where: { tenantId, createdAt: { gte: range.start, lt: range.end } },
        _count: { _all: true },
      }),
    ]);
    const [departments, memberships, connections] = await Promise.all([
      this.prisma.department.findMany({ where: { tenantId } }),
      this.prisma.tenantMembership.findMany({ where: { tenantId }, include: { user: true } }),
      this.prisma.messagingConnection.findMany({ where: { tenantId } }),
    ]);
    const customerCounts = new Map<string, { nome: string; cor: string; total: number }>();
    for (const row of byCustomer) {
      const customer = row.contact.customer;
      if (!customer) continue;
      const item = customerCounts.get(customer.id) ?? {
        nome: customer.name,
        cor: customer.color,
        total: 0,
      };
      item.total += 1;
      customerCounts.set(customer.id, item);
    }
    return {
      byDepartment: byDepartment.map((row) => {
        const department = departments.find((item) => item.id === row.departmentId);
        return {
          nome: department?.name ?? "Sem departamento",
          cor: department?.color ?? "#64748b",
          total: row._count._all,
        };
      }),
      byAgent: byAgent.map((row) => {
        const membership = memberships.find((item) => item.id === row.assignedMembershipId);
        return {
          nome: membership?.presentationName?.trim() || "Sem atendente",
          total: row._count._all,
        };
      }),
      byCustomer: [...customerCounts.values()],
      byConnection: byConnection.map((row) => {
        const connection = connections.find((item) => item.id === row.connectionId);
        return { nome: connection?.name ?? "Sem instância", total: row._count._all };
      }),
    };
  }

  private recentConversations(
    tenantId: string,
    scope: Prisma.ConversationWhereInput,
    current: AuthenticatedUser,
  ) {
    return this.prisma.conversation
      .findMany({
        where: {
          tenantId,
          archivedAt: null,
          AND: [scope, { protocol: { not: null } }, { NOT: { protocol: "" } }],
        },
        include: conversationInclude,
        orderBy: [{ lastMessageAt: "desc" }, { updatedAt: "desc" }, { id: "desc" }],
        take: 10,
      })
      .then((items) => items.map((conversation) => serializeConversation(conversation, current)));
  }
}

const DASHBOARD_VISUALIZATIONS = new Set([
  "columns",
  "bars",
  "line",
  "pie",
  "donut",
  "gauge",
  "table",
  "cards",
]);
const DASHBOARD_DATA_SOURCES = new Set([
  "records",
  "conversations",
  "messages",
  "contacts",
  "activity",
]);

function validateDashboardConfiguration(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new BadRequestException("Configuração do dashboard inválida.");
  }
  const candidate = value as Record<string, unknown>;
  if (candidate.version !== 2 || !Array.isArray(candidate.components)) {
    throw new BadRequestException("Versão da configuração do dashboard inválida.");
  }
  const nativeRevision =
    candidate.nativeRevision === undefined ? 1 : Number(candidate.nativeRevision);
  if (!Number.isInteger(nativeRevision) || nativeRevision < 1 || nativeRevision > 8) {
    throw new BadRequestException("Revisão da configuração do dashboard inválida.");
  }
  if (candidate.components.length > 100) {
    throw new BadRequestException("Quantidade de componentes do dashboard excedida.");
  }
  const ids = new Set<string>();
  const components = candidate.components.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new BadRequestException("Componente do dashboard inválido.");
    }
    const component = item as Record<string, unknown>;
    const id = typeof component.id === "string" ? component.id.trim() : "";
    const title = typeof component.title === "string" ? component.title.trim() : "";
    if (!id || ids.has(id) || !title || title.length > 120) {
      throw new BadRequestException("Identificação ou título do componente inválido.");
    }
    ids.add(id);
    if (
      typeof component.visible !== "boolean" ||
      !DASHBOARD_VISUALIZATIONS.has(String(component.visualization)) ||
      ![1, 2, 3, 4].includes(Number(component.columns)) ||
      !DASHBOARD_DATA_SOURCES.has(String(component.dataSource)) ||
      typeof component.groupBy !== "string" ||
      (component.labelAngle !== undefined &&
        (typeof component.labelAngle !== "number" ||
          !Number.isFinite(component.labelAngle) ||
          Math.abs(component.labelAngle) > 90)) ||
      !["count", "percentage"].includes(String(component.valueMode))
    ) {
      throw new BadRequestException("Propriedades do componente do dashboard inválidas.");
    }
    let normalized = {
      id,
      title,
      visible: component.visible,
      visualization: component.visualization,
      columns: component.columns,
      dataSource: component.dataSource,
      groupBy: component.groupBy,
      valueMode: component.valueMode,
      ...(component.labelAngle === undefined ? {} : { labelAngle: component.labelAngle }),
    };
    if (
      nativeRevision < 3 &&
      id === "ticketRequesterRanking" &&
      normalized.dataSource === "records" &&
      normalized.groupBy === "ticketRequesterContact"
    ) {
      normalized = { ...normalized, visualization: "table", columns: 1 };
    }
    if (nativeRevision < 4 && id === "tag") normalized = { ...normalized, columns: 1 };
    if (
      nativeRevision < 5 &&
      id === "ticketRequesterRanking" &&
      normalized.dataSource === "records" &&
      normalized.groupBy === "ticketRequesterContact"
    ) {
      normalized = {
        ...normalized,
        dataSource: "conversations",
        groupBy: "conversationContact",
        title:
          title === "Top 10 contatos que abriram chamados"
            ? "Top 10 contatos que mais abrem conversas"
            : title,
      };
    }
    if (
      nativeRevision < 7 &&
      id === "distribution" &&
      normalized.dataSource === "conversations" &&
      normalized.groupBy === "status"
    ) {
      normalized = { ...normalized, dataSource: "records", groupBy: "queue" };
    }
    if (
      nativeRevision < 8 &&
      (normalized.labelAngle === undefined || normalized.labelAngle === 0)
    ) {
      if (
        id === "messages" &&
        normalized.visualization === "line" &&
        normalized.dataSource === "messages" &&
        normalized.groupBy === "hour"
      ) {
        normalized = { ...normalized, labelAngle: -45 };
      } else if (
        normalized.visualization === "columns" &&
        ["agent", "tag", "connection"].includes(id) &&
        normalized.dataSource === "conversations" &&
        normalized.groupBy === id
      ) {
        delete normalized.labelAngle;
      }
    }
    return normalized;
  });
  return { version: 2, nativeRevision: 8, components };
}

function conversationWhere(
  tenantId: string,
  query: OperationalQuery,
  range: { start: Date; end: Date },
) {
  if (query.conversationId) {
    return {
      tenantId,
      id: query.conversationId,
      status: ConversationStatus.FECHADA,
      archivedAt: null,
    } satisfies Prisma.ConversationWhereInput;
  }
  const where: Prisma.ConversationWhereInput = {
    ...closedConversationWhere(tenantId, range),
  };
  const status = parseConversationStatus(query.status);
  if (status && status !== ConversationStatus.FECHADA) {
    where.id = "__history_only_closed_conversations__";
  }
  if (query.departmentId) where.departmentId = query.departmentId;
  if (query.assignedMembershipId) where.assignedMembershipId = query.assignedMembershipId;
  if (query.contactId) where.contactId = query.contactId;
  if (query.customerId) where.contact = { customerId: query.customerId };
  if (query.connectionId) where.connectionId = query.connectionId;
  if (query.conversationType === "contacts") where.conversationType = ConversationType.DIRECT;
  if (query.conversationType === "groups") where.conversationType = ConversationType.GROUP;
  const q = query.q?.trim();
  if (q) {
    where.AND = [
      {
        OR: [
          { protocol: { contains: q, mode: "insensitive" } },
          { lastMessagePreview: { contains: q, mode: "insensitive" } },
          { contact: { name: { contains: q, mode: "insensitive" } } },
          { contact: { phone: { contains: q, mode: "insensitive" } } },
          { groupName: { contains: q, mode: "insensitive" } },
          {
            assignedMembershipId: null,
            assignedMembershipNameSnapshot: { contains: q, mode: "insensitive" },
          },
          { assignedMembership: { presentationName: { contains: q, mode: "insensitive" } } },
          { department: { name: { contains: q, mode: "insensitive" } } },
        ],
      },
    ];
  }
  return where;
}

function parseConversationStatus(status?: string) {
  if (!status) return null;
  const normalized = status.trim().toUpperCase();
  if (!normalized) return null;
  if (!Object.values(ConversationStatus).includes(normalized as ConversationStatus)) {
    throw new BadRequestException({
      code: "OPERATIONS_STATUS_INVALID",
      message: "Status de conversa inválido.",
    });
  }
  return normalized as ConversationStatus;
}

function serializeConversation(
  conversation: Prisma.ConversationGetPayload<{ include: typeof conversationInclude }>,
  current: Pick<AuthenticatedUser, "roleKey" | "permissions">,
) {
  const canViewPhone = current.permissions?.includes("chat.phone.read") === true;
  const additionalFields = projectContactAdditionalFields(
    conversation.tenantId,
    conversation.contact.customFieldValues,
    current,
    { serializeType: (type) => type.toLowerCase() },
  );
  return {
    id: conversation.id,
    tenantId: conversation.tenantId,
    contact_id: conversation.contactId,
    department_id: conversation.departmentId,
    assigned_membership_id: conversation.assignedMembershipId,
    assigned_membership_name_snapshot: conversation.assignedMembershipNameSnapshot,
    status: conversation.status.toLowerCase(),
    protocolo: conversation.protocol,
    created_at: conversation.createdAt.toISOString(),
    updated_at: conversation.updatedAt.toISOString(),
    closed_at: conversation.closedAt?.toISOString() ?? null,
    last_message_at: (conversation.lastMessageAt ?? conversation.updatedAt).toISOString(),
    lastMessagePreview: conversation.lastMessagePreview,
    unreadCount: conversation.unreadCount,
    is_group: conversation.conversationType === ConversationType.GROUP,
    group_name: conversation.groupName,
    contact: {
      id: conversation.contact.id,
      nome: conversation.contact.name,
      avatar_url: conversation.isGroup
        ? ((conversation.groupImageUrl || conversation.contact.avatarUrl) ?? null)
        : (conversation.contact.avatarUrl ?? null),
      telefone: canViewPhone ? conversation.contact.phone : null,
      customer: conversation.contact.customer
        ? {
            id: conversation.contact.customer.id,
            nome: conversation.contact.customer.name,
            cor: conversation.contact.customer.color,
          }
        : null,
      ...additionalFields,
    },
    department: conversation.department
      ? {
          id: conversation.department.id,
          nome: conversation.department.name,
          cor: conversation.department.color,
        }
      : null,
    agent: conversation.assignedMembership
      ? {
          id: conversation.assignedMembership.user.id,
          membershipId: conversation.assignedMembership.id,
          nome: conversation.assignedMembership.presentationName,
          email: conversation.assignedMembership.user.email,
        }
      : null,
    connection: conversation.connection
      ? {
          id: conversation.connection.id,
          name: conversation.connection.name,
          color: conversation.connection.color ?? null,
          status: conversation.connection.status.toLowerCase(),
        }
      : null,
  };
}

function serializeHistoryConversation(
  conversation: Prisma.ConversationGetPayload<{ include: typeof historyConversationInclude }>,
  current: Pick<AuthenticatedUser, "roleKey" | "permissions">,
) {
  const serialized = serializeConversation(conversation, current);
  const closureMessage = conversation.messages?.[0];
  const closureMembership = closureMessage?.authorMembership;
  const preservedCloserName = closureMessage?.participantName?.trim();
  const fallbackMembership = conversation.assignedMembership;
  return {
    ...serialized,
    closed_by: closureMembership
      ? {
          id: closureMembership.user.id,
          membershipId: closureMembership.id,
          nome: closureMembership.presentationName?.trim(),
          email: closureMembership.user.email,
        }
      : preservedCloserName
        ? {
            id: null,
            membershipId: null,
            nome: preservedCloserName,
            email: null,
          }
        : fallbackMembership
          ? {
              id: fallbackMembership.user.id,
              membershipId: fallbackMembership.id,
              nome: fallbackMembership.presentationName?.trim(),
              email: fallbackMembership.user.email,
            }
          : null,
  };
}

function periodRange(
  query: OperationalQuery,
  fallback: OperationalQuery["period"] = "today",
  timezone = "UTC",
) {
  const period = query.period ?? fallback;
  const now = new Date();
  const today = calendarDateInTimezone(now, timezone);
  const startOfToday = startOfDayInTimezone(today.year, today.month, today.day, timezone);
  if (period === "custom" && query.start && query.end) {
    const startDate = parseDateValue(query.start);
    const endDate = parseDateValue(query.end);
    const start = startOfDayInTimezone(startDate.year, startDate.month, startDate.day, timezone);
    const nextDate = shiftCalendarDate(endDate, 1);
    const end = startOfDayInTimezone(nextDate.year, nextDate.month, nextDate.day, timezone);
    return { start, end };
  }
  if (period === "yesterday") {
    const yesterday = shiftCalendarDate(today, -1);
    const start = startOfDayInTimezone(yesterday.year, yesterday.month, yesterday.day, timezone);
    return { start, end: startOfToday };
  }
  if (period === "week") {
    const weekday = new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay();
    const weekStart = shiftCalendarDate(today, -weekday);
    const start = startOfDayInTimezone(weekStart.year, weekStart.month, weekStart.day, timezone);
    return { start, end: now };
  }
  if (period === "previous_week") {
    const weekday = new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay();
    const currentWeekStart = shiftCalendarDate(today, -weekday);
    const previousWeekStart = shiftCalendarDate(currentWeekStart, -7);
    const start = startOfDayInTimezone(
      previousWeekStart.year,
      previousWeekStart.month,
      previousWeekStart.day,
      timezone,
    );
    const end = startOfDayInTimezone(
      currentWeekStart.year,
      currentWeekStart.month,
      currentWeekStart.day,
      timezone,
    );
    return { start, end };
  }
  if (period === "month") {
    const start = startOfDayInTimezone(today.year, today.month, 1, timezone);
    return { start, end: now };
  }
  if (period === "previous_month") {
    const previousMonth = shiftCalendarDate({ ...today, day: 1 }, -1);
    const start = startOfDayInTimezone(previousMonth.year, previousMonth.month, 1, timezone);
    const end = startOfDayInTimezone(today.year, today.month, 1, timezone);
    return { start, end };
  }
  if (period === "year") {
    const start = startOfDayInTimezone(today.year, 1, 1, timezone);
    return { start, end: now };
  }
  if (period === "previous_year") {
    const start = startOfDayInTimezone(today.year - 1, 1, 1, timezone);
    const end = startOfDayInTimezone(today.year, 1, 1, timezone);
    return { start, end };
  }
  if (period === "7d" || period === "30d") {
    const date = shiftCalendarDate(today, -(period === "7d" ? 6 : 29));
    const start = startOfDayInTimezone(date.year, date.month, date.day, timezone);
    return { start, end: now };
  }
  return { start: startOfToday, end: now };
}

type CalendarDate = { year: number; month: number; day: number };

function calendarDateInTimezone(date: Date, timezone: string): CalendarDate {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((item) => item.type === type)?.value);
  return { year: part("year"), month: part("month"), day: part("day") };
}

function startOfDayInTimezone(year: number, month: number, day: number, timezone: string) {
  const utcMidnight = new Date(Date.UTC(year, month - 1, day));
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  }).formatToParts(utcMidnight);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((item) => item.type === type)?.value);
  const localizedAsUtc = Date.UTC(
    part("year"),
    part("month") - 1,
    part("day"),
    part("hour"),
    part("minute"),
    part("second"),
  );
  return new Date(utcMidnight.getTime() - (localizedAsUtc - utcMidnight.getTime()));
}

function parseDateValue(value: string): CalendarDate {
  const [year, month, day] = value.split("-").map(Number);
  return { year, month, day };
}

function shiftCalendarDate(date: CalendarDate, days: number): CalendarDate {
  const shifted = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

function previousRange(range: { start: Date; end: Date }) {
  const duration = range.end.getTime() - range.start.getTime();
  return { start: new Date(range.start.getTime() - duration), end: range.start };
}

function withComparison(
  current: Record<string, number | null>,
  previous: Record<string, number | null>,
) {
  return Object.fromEntries(
    Object.entries(current).map(([key, value]) => [
      key,
      {
        value,
        previous: previous[key] ?? null,
        changePercent: value === null ? null : percentChange(value, previous[key] ?? 0),
      },
    ]),
  );
}

function percentChange(value: number, previous: number) {
  if (previous === 0) return value === 0 ? 0 : 100;
  return Math.round(((value - previous) / previous) * 10_000) / 100;
}

function percentage(value: number, total: number) {
  if (total <= 0) return 100;
  return Math.round((value / total) * 10_000) / 100;
}

function averageMinutes(values: number[]) {
  if (values.length === 0) return null;
  const averageMs = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.round((averageMs / 60_000) * 100) / 100;
}

function serializeRange(range: { start: Date; end: Date }) {
  return { start: range.start.toISOString(), end: range.end.toISOString() };
}

function csv(rows: Array<Record<string, string | number | null>>) {
  const headers = Object.keys(rows[0] ?? { vazio: "" });
  const lines = [
    headers.join(","),
    ...rows.map((row) => headers.map((header) => csvCell(row[header])).join(",")),
  ];
  return lines.join("\n");
}

function csvCell(value: string | number | null | undefined) {
  const text = String(value ?? "");
  return `"${text.replace(/"/g, '""')}"`;
}

function xlsx(rows: Array<Record<string, string | number | null>>) {
  const headers = Object.keys(rows[0] ?? { vazio: "" });
  const sheetRows = [
    headers,
    ...rows.map((row) => headers.map((header) => String(row[header] ?? ""))),
  ];
  const sheetData = sheetRows
    .map(
      (row, rowIndex) =>
        `<row r="${rowIndex + 1}">${row
          .map((value, columnIndex) => {
            const ref = `${columnName(columnIndex)}${rowIndex + 1}`;
            return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(value)}</t></is></c>`;
          })
          .join("")}</row>`,
    )
    .join("");
  const files = new Map<string, string | Buffer>([
    [
      "[Content_Types].xml",
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    ],
    [
      "_rels/.rels",
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    ],
    [
      "xl/workbook.xml",
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Atendimento" sheetId="1" r:id="rId1"/></sheets></workbook>',
    ],
    [
      "xl/_rels/workbook.xml.rels",
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    ],
    [
      "xl/worksheets/sheet1.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetData}</sheetData></worksheet>`,
    ],
  ]);
  return zipStore(files);
}

function pdf(rows: Array<Record<string, string | number | null>>) {
  const lines = [
    "Trixus - Relatorio de atendimento",
    ...rows
      .slice(0, 60)
      .map((row) =>
        [row.protocolo, row.contato, row.cliente, row.departamento, row.status]
          .map((value) => String(value ?? ""))
          .join(" | "),
      ),
  ];
  const content = lines
    .map((line, index) => `BT /F1 9 Tf 40 ${780 - index * 12} Td (${escapePdf(line)}) Tj ET`)
    .join("\n");
  const objects = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj",
    "4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj",
    `5 0 obj << /Length ${Buffer.byteLength(content, "utf8")} >> stream\n${content}\nendstream endobj`,
  ];
  let body = "%PDF-1.4\n";
  const offsets = [0];
  for (const object of objects) {
    offsets.push(Buffer.byteLength(body, "utf8"));
    body += `${object}\n`;
  }
  const xref = Buffer.byteLength(body, "utf8");
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets
    .slice(1)
    .map((offset) => `${offset.toString().padStart(10, "0")} 00000 n \n`)
    .join("");
  body += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return body;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeXml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapePdf(value: string) {
  return value.replace(/[\\()]/g, "\\$&").replace(/[^\x20-\x7E]/g, "?");
}

function columnName(index: number) {
  let name = "";
  let current = index + 1;
  while (current > 0) {
    const mod = (current - 1) % 26;
    name = String.fromCharCode(65 + mod) + name;
    current = Math.floor((current - mod) / 26);
  }
  return name;
}

function zipStore(files: Map<string, string | Buffer>) {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of files) {
    const nameBuffer = Buffer.from(name);
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(0, 10);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuffer, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(0, 12);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuffer);
    offset += local.length + nameBuffer.length + data.length;
  }
  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.size, 8);
  end.writeUInt16LE(files.size, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

function crc32(data: Buffer) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let index = 0; index < 8; index += 1) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}
