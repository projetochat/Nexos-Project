import { lockControlLifecycle } from "./control-lifecycle-lock";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { hash } from "bcryptjs";
import { Prisma, TenantStatus } from "../generated/prisma";
import type { AuthenticatedUser } from "../auth/auth.types";
import { PrismaService } from "../prisma/prisma.service";
import { ensureDefaultTenantDepartment } from "../crm/provisioning/default-department";
import { seedInitialTenantRoles } from "../auth/provisioning/initial-roles";
import {
  assertInitialAdministratorAvailable,
  createInitialTenantAdministrator,
} from "../auth/provisioning/initial-administrator";
import { initializeTenantOnboarding } from "../onboarding/onboarding.persistence";
import { ControlEntitlementsService } from "./control-entitlements.service";
import {
  CONTROL_MIGRATION_PREFIX,
  controlPolicyEnabled,
  readControlPolicy,
} from "./control-policy";
import { controlRootTenantId, isControlRoot, ROOT_TENANT_REGISTRY_KEY } from "./control-root";
import type { CreateControlTenantDto, TransitionControlTenantDto } from "./control-tenants.dto";
const transitions: Record<TenantStatus, TenantStatus[]> = {
  PROVISIONING: ["TRIAL", "ACTIVE", "SUSPENDED"],
  TRIAL: ["ACTIVE", "SUSPENDED"],
  ACTIVE: ["PAST_DUE", "SUSPENDED"],
  PAST_DUE: ["ACTIVE", "SUSPENDED"],
  SUSPENDED: ["ACTIVE", "TERMINATED"],
  TERMINATED: [],
};
const tenantSelection = {
  id: true,
  name: true,
  slug: true,
  status: true,
  timezone: true,
  locale: true,
  activatedAt: true,
  suspendedAt: true,
  terminatedAt: true,
  createdAt: true,
} as const;
@Injectable()
export class ControlTenantsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ControlEntitlementsService) private readonly entitlements: ControlEntitlementsService,
  ) {}
  private enabled() {
    if (!controlPolicyEnabled())
      throw new ForbiddenException({ code: "CONTROL_ENTITLEMENTS_NOT_ENABLED" });
  }
  async list(page: number, pageSize: number) {
    if (
      !Number.isInteger(page) ||
      page < 1 ||
      page > 100000 ||
      !Number.isInteger(pageSize) ||
      pageSize < 1 ||
      pageSize > 100
    )
      throw new BadRequestException("Paginação inválida.");
    const [items, total] = await Promise.all([
      this.prisma.tenant.findMany({
        select: tenantSelection,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.tenant.count(),
    ]);
    const rows = await this.prisma.platformSetting.findMany({
      where: {
        key: {
          in: [
            ROOT_TENANT_REGISTRY_KEY,
            ...items.map((item) => CONTROL_MIGRATION_PREFIX + item.id),
          ],
        },
      },
      select: { key: true, value: true },
    });
    const rootId = controlRootTenantId(rows);
    return {
      items: items.map((item) => ({
        ...item,
        root: item.id === rootId,
        migrated: rows.some((row) => row.key === CONTROL_MIGRATION_PREFIX + item.id),
      })),
      total,
      page,
      pageSize,
      mutationsEnabled: controlPolicyEnabled(),
    };
  }
  async detail(id: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id }, select: tenantSelection });
    if (!tenant) throw new NotFoundException("Tenant não encontrada.");
    return {
      ...tenant,
      root: await isControlRoot(this.prisma, id),
      ...(await this.entitlements.read(id)),
      mutationsEnabled: controlPolicyEnabled(),
    };
  }
  async create(dto: CreateControlTenantDto, actor: AuthenticatedUser) {
    this.enabled();
    const name = dto.name?.trim();
    const email = dto.admin?.email?.trim().toLowerCase();
    const adminName = dto.admin?.name?.trim();
    if (
      !name ||
      !email ||
      !adminName ||
      !dto.entitlements ||
      typeof dto.admin.password !== "string" ||
      dto.admin.password.length < 8 ||
      Buffer.byteLength(dto.admin.password, "utf8") > 72 ||
      !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(dto.slug)
    )
      throw new BadRequestException("Revise os dados da empresa e do administrador inicial.");
    if (!["ACTIVE", "TRIAL"].includes(dto.initialStatus))
      throw new BadRequestException("Situação inicial inválida.");
    try {
      new Intl.DateTimeFormat(dto.locale, { timeZone: dto.timezone }).format();
    } catch {
      throw new BadRequestException("Idioma ou fuso horário inválido.");
    }
    if (dto.entitlements.mode !== "legacy")
      throw new BadRequestException(
        "O provisionamento inicial utiliza limites da empresa. Alocações por produto exigem configuração explícita posterior.",
      );
    const passwordHash = await hash(dto.admin.password, 12);
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          await assertInitialAdministratorAvailable({ user: tx.user }, email);
          const tenant = await tx.tenant.create({
            data: {
              name,
              legalName: name,
              displayName: name,
              slug: dto.slug,
              timezone: dto.timezone,
              locale: dto.locale,
              status: dto.initialStatus,
              activatedAt: new Date(),
              technicalEmail: email,
            },
          });
          const department = await ensureDefaultTenantDepartment(
            { department: tx.department },
            tenant.id,
          );
          const roles = await seedInitialTenantRoles(
            { permission: tx.permission, role: tx.role, rolePermission: tx.rolePermission },
            tenant.id,
            department.id,
          );
          await initializeTenantOnboarding(tx, tenant.id);
          const membership = await createInitialTenantAdministrator(
            { $queryRaw: tx.$queryRaw.bind(tx), tenantMembership: tx.tenantMembership },
            tenant.id,
            roles.tenant_admin.id,
            { email, name: adminName, passwordHash },
          );
          const policy = await this.entitlements.saveInTransaction(
            tx,
            tenant.id,
            { ...dto.entitlements, expectedRevision: 0 },
            actor,
          );
          if (policy.limits.maxUsers < 1)
            throw new BadRequestException(
              "O limite de usuários deve comportar o administrador inicial.",
            );
          await tx.platformAuditLog.create({
            data: {
              actorUserId: actor.userId,
              actorPlatformRole: actor.platformRole,
              action: "control.tenant.created",
              targetType: "tenant",
              targetId: tenant.id,
              tenantId: tenant.id,
              metadataJson: {
                slug: tenant.slug,
                membershipId: membership.id,
                policyRevision: policy.revision,
                initialStatus: tenant.status,
                reason: dto.entitlements.reason,
              },
            },
          });
          return {
            tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug, status: tenant.status },
            membershipId: membership.id,
            policyRevision: policy.revision,
          };
        },
        { maxWait: 10000, timeout: 30000 },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
        throw new ConflictException({
          code: "CONTROL_PROVISIONING_CONFLICT",
          message: "O identificador ou e-mail já foi cadastrado. Atualize a consulta.",
        });
      throw error;
    }
  }
  async transition(
    id: string,
    dto: TransitionControlTenantDto,
    actor: AuthenticatedUser,
    auditAction = "control.tenant.status.changed",
    allowSameStatus = false,
  ) {
    this.enabled();
    if (!dto.reason?.trim() || dto.reason.trim().length < 3)
      throw new BadRequestException("Informe o motivo da alteração.");
    return this.prisma.$transaction((tx) =>
      this.transitionInTransaction(tx, id, dto, actor, auditAction, allowSameStatus),
    );
  }
  async transitionInTransaction(
    tx: Prisma.TransactionClient,
    id: string,
    dto: TransitionControlTenantDto,
    actor: AuthenticatedUser,
    auditAction = "control.tenant.status.changed",
    allowSameStatus = false,
  ) {
    this.enabled();
    await lockControlLifecycle(tx, id);
    const tenant = await tx.tenant.findUnique({ where: { id }, select: tenantSelection });
    if (!tenant) throw new NotFoundException("Tenant não encontrada.");
    if (!(await readControlPolicy(tx, id)))
      throw new ConflictException({ code: "CONTROL_MIGRATION_REQUIRED" });
    if (tenant.status !== dto.expectedStatus)
      throw new ConflictException({ code: "CONTROL_TENANT_STATUS_CONFLICT" });
    if (
      !(allowSameStatus && tenant.status === dto.status) &&
      !transitions[tenant.status].includes(dto.status)
    )
      throw new ConflictException({ code: "TENANT_STATUS_TRANSITION_INVALID" });
    if (dto.confirmSlug !== tenant.slug)
      throw new BadRequestException("Confirme o identificador da empresa.");
    if (await isControlRoot(tx, id))
      throw new ConflictException({
        code: "ROOT_TENANT_LIFECYCLE_PROTECTED",
        message: "O ciclo de vida da tenant raiz exige uma operação administrativa específica.",
      });
    const now = new Date();
    const updated = await tx.tenant.update({
      where: { id },
      data: {
        status: dto.status,
        authRevokedAt: now,
        suspensionReason:
          dto.status === "SUSPENDED"
            ? allowSameStatus
              ? dto.reason
              : dto.reason.trim()
            : dto.status === "ACTIVE"
              ? null
              : undefined,
        suspendedAt: dto.status === "SUSPENDED" ? now : dto.status === "ACTIVE" ? null : undefined,
        terminatedAt: dto.status === "TERMINATED" ? now : undefined,
      },
    });
    await tx.platformAuditLog.create({
      data: {
        actorUserId: actor.userId,
        actorPlatformRole: actor.platformRole,
        action: auditAction,
        targetType: "tenant",
        targetId: id,
        tenantId: id,
        metadataJson: {
          previousStatus: tenant.status,
          nextStatus: updated.status,
          reason: dto.reason.trim(),
        },
      },
    });
    return updated;
  }
}
