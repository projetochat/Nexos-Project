import { isRegisteredRootTenant } from "../auth/root-tenant-registry";
import { CENTRAL_ACCESS, isCentralPermission } from "../auth/central-permissions";
import { chatModulePermissionAllowed } from "../auth/module-permissions";
import { RealtimeService } from "../realtime/realtime.service";
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { isPermissionKey, PERMISSIONS } from "../auth/permissions.constants";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RequirePermissions } from "../auth/permissions.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";
import { Prisma } from "../generated/prisma";
import { roleChatScopes } from "../auth/connection-access";
import { PrismaService } from "../prisma/prisma.service";
import { normalizeRegistrationText } from "../common/registration-case";
import {
  ConfirmDeletionDto,
  type DeletionImpactPreview,
  deletionSnapshot,
} from "../common/deletion-impact";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { CreateRoleDto } from "./dto/create-role.dto";
import { SetFavoriteDepartmentDto } from "./dto/set-favorite-department.dto";
import { UpdateRoleDto } from "./dto/update-role.dto";

@Controller()
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class RolesController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(RealtimeService) private readonly realtime: RealtimeService,
    @Inject(PlanEntitlementService)
    private readonly entitlements?: PlanEntitlementService,
  ) {}

  @Get("permissions")
  @RequirePermissions("roles.read")
  async listPermissions(@CurrentUser() current: AuthenticatedUser) {
    const root =
      !current.portalAccessId &&
      !current.impersonationSessionId &&
      !current.parentSessionId &&
      (await isRegisteredRootTenant(this.prisma, current.tenantId));
    return PERMISSIONS.filter((id) => root || !isCentralPermission(id)).map((id) => ({ id }));
  }

  @Get("roles")
  @RequirePermissions("roles.read")
  async list(@CurrentUser() current: AuthenticatedUser) {
    const roles = await this.prisma.role.findMany({
      where: { tenantId: current.tenantId },
      orderBy: [{ system: "desc" }, { name: "asc" }],
      include: { permissions: true },
    });
    return roles.map((role) => this.serialize(role));
  }

  @Get("roles/scope-options")
  @RequirePermissions("roles.read")
  async scopeOptions(@CurrentUser() current: AuthenticatedUser) {
    const connectionIds = current.roleKey === "tenant_admin" ? null : (current.connectionIds ?? []);
    const departmentIds =
      current.roleKey === "tenant_admin" ? null : (current.chatDepartmentIds ?? []);
    const editorScopes =
      current.chatScopes ??
      (current.connectionIds ?? []).map((connectionId) => ({
        connectionId,
        departmentIds: current.chatDepartmentIds ?? [],
        favoriteDepartmentId: null,
      }));
    const [connections, departments] = await Promise.all([
      this.prisma.messagingConnection.findMany({
        where: {
          tenantId: current.tenantId,
          providerType: "EVOLUTION",
          archivedAt: null,
          ...(connectionIds === null ? {} : { id: { in: connectionIds } }),
        },
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          status: true,
          departments: {
            where: { department: { active: true } },
            select: {
              department: {
                select: { id: true, name: true, description: true, color: true, icon: true },
              },
            },
          },
        },
      }),
      this.prisma.department.findMany({
        where: {
          tenantId: current.tenantId,
          active: true,
          ...(departmentIds === null ? {} : { id: { in: departmentIds } }),
        },
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      }),
    ]);
    const scopedConnections = connections.map((connection) => ({
      id: connection.id,
      name: connection.name,
      status: connection.status.toLowerCase(),
      departments: (connection.departments ?? [])
        .map(({ department }) => department)
        .filter(
          (department) =>
            current.roleKey === "tenant_admin" ||
            editorScopes.some(
              (scope) =>
                scope.connectionId === connection.id && scope.departmentIds.includes(department.id),
            ),
        ),
    }));
    return {
      connections: scopedConnections.filter((connection) => connection.departments.length > 0),
      departments,
    };
  }

  @Get("roles/:id")
  @RequirePermissions("roles.read")
  async findOne(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    const role = await this.findRoleOrThrow(id, current.tenantId);
    return this.serialize(role);
  }

  @Get("roles/:id/deletion-preview")
  @RequirePermissions("roles.delete")
  async deletionPreview(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.buildDeletionPreview(id, current.tenantId);
  }

  @Post("roles")
  @RequirePermissions("roles.create")
  async create(@Body() dto: CreateRoleDto, @CurrentUser() current: AuthenticatedUser) {
    const permissionIds = normalizePermissionIds(dto.permissionIds);
    this.assertPermissions(permissionIds);
    await this.assertCentralPermissionScope(permissionIds, current);
    this.assertPermissionDependencies(permissionIds);
    this.assertCanGrantPermissions(permissionIds, current);
    await this.assertMetadataScope(dto.metadata, current);
    const name = await normalizeRegistrationText(
      this.prisma,
      current.tenantId,
      "accessProfiles",
      dto.name,
    );
    const key = (dto.key ?? name)
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
    if (!key) throw new BadRequestException("Key de role invalida.");
    if (key === "tenant_admin" || normalizeRoleName(name) === "administrador") {
      throw new BadRequestException("O nome Administrador é reservado para gestão do sistema.");
    }

    const role = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM "tenants" WHERE id = ${current.tenantId} FOR UPDATE`,
      );
      await this.assertEnabledModulePermissions(permissionIds, current.tenantId);
      await this.ensureNameAvailable(tx, current.tenantId, name);
      await this.ensurePermissions(tx, permissionIds);
      return tx.role.create({
        data: {
          tenantId: current.tenantId,
          key,
          name,
          description: dto.description?.trim() || null,
          active: dto.active ?? true,
          metadata:
            dto.metadata === undefined ? undefined : JSON.parse(JSON.stringify(dto.metadata)),
          system: false,
          permissions: {
            create: permissionIds.map((permissionId) => ({ permissionId })),
          },
        },
        include: { permissions: true },
      });
    });
    return this.serialize(role);
  }

  @Patch("roles/:id")
  @RequirePermissions("roles.update")
  async update(
    @Param("id") id: string,
    @Body() dto: UpdateRoleDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    const existing = await this.findRoleOrThrow(id, current.tenantId);
    const name =
      dto.name === undefined
        ? undefined
        : await normalizeRegistrationText(
            this.prisma,
            current.tenantId,
            "accessProfiles",
            dto.name,
          );
    this.assertAdministratorRoleProtected(existing);
    const permissionIds = dto.permissionIds ? normalizePermissionIds(dto.permissionIds) : undefined;
    if (name !== undefined && normalizeRoleName(name) === "administrador") {
      throw new BadRequestException("O nome Administrador é reservado para gestão do sistema.");
    }
    if (permissionIds) {
      this.assertPermissions(permissionIds);
      await this.assertCentralPermissionScope(permissionIds, current);
      this.assertPermissionDependencies(permissionIds);
    }
    if (permissionIds) {
      this.assertCanGrantPermissions(
        permissionIds,
        current,
        normalizePermissionIds(existing.permissions.map((permission) => permission.permissionId)),
      );
    }
    await this.assertMetadataScope(dto.metadata, current, existing.metadata);
    if (dto.active !== undefined && dto.active !== existing.active) {
      this.assertCanGrantPermissions(
        existing.permissions.map((p) => p.permissionId).filter(isCentralPermission),
        current,
      );
    }
    const authorizationChanged =
      permissionIds !== undefined ||
      dto.metadata !== undefined ||
      (dto.active !== undefined && dto.active !== existing.active);
    const { role, affectedMembershipIds } = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM "tenants" WHERE id = ${current.tenantId} FOR UPDATE`,
      );
      if (await isRegisteredRootTenant(tx, current.tenantId)) {
        const latest = await tx.role.findFirst({
          where: { id, tenantId: current.tenantId },
          include: { permissions: { select: { permissionId: true } } },
        });
        if (!latest) throw new NotFoundException("Role não encontrada.");
        if (permissionIds)
          this.assertCanGrantPermissions(
            permissionIds,
            current,
            latest.permissions.map((p) => p.permissionId),
          );
        if (dto.active !== undefined && dto.active !== latest.active)
          this.assertCanGrantPermissions(
            latest.permissions.map((p) => p.permissionId).filter(isCentralPermission),
            current,
          );
      }

      if (permissionIds) {
        await this.assertEnabledModulePermissions(
          permissionIds,
          current.tenantId,
          normalizePermissionIds(existing.permissions.map((permission) => permission.permissionId)),
        );
      }
      if (name !== undefined) {
        await this.ensureNameAvailable(tx, current.tenantId, name, existing.id);
      }
      if (permissionIds) {
        await this.ensurePermissions(tx, permissionIds);
        await tx.rolePermission.deleteMany({ where: { roleId: existing.id } });
        await tx.rolePermission.createMany({
          data: permissionIds.map((permissionId) => ({
            roleId: existing.id,
            permissionId,
          })),
          skipDuplicates: true,
        });
      }
      const role = await tx.role.update({
        where: { id: existing.id },
        data: {
          name,
          description: dto.description === undefined ? undefined : dto.description.trim() || null,
          active: dto.active,
          metadata:
            dto.metadata === undefined ? undefined : JSON.parse(JSON.stringify(dto.metadata)),
        },
        include: { permissions: true },
      });
      if (!authorizationChanged) return { role, affectedMembershipIds: [] as string[] };
      const affectedMemberships = await tx.tenantMembership.findMany({
        where: { tenantId: current.tenantId, roleId: existing.id },
        select: { id: true },
      });
      const affectedMembershipIds = affectedMemberships.map((membership) => membership.id);
      return { role, affectedMembershipIds };
    });
    for (const membershipId of affectedMembershipIds) {
      this.realtime.publish({ membershipId }, "authorization.updated", {
        membershipId,
        reason: "role.updated",
      });
    }
    this.realtime.publish({ tenantId: current.tenantId }, "instance-access.updated", {
      roleId: role.id,
    });
    return this.serialize(role);
  }

  @Patch("roles/:id/favorite-department")
  @RequirePermissions("roles.update")
  async setFavoriteDepartment(
    @Param("id") id: string,
    @Body() dto: SetFavoriteDepartmentDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    const existing = await this.findRoleOrThrow(id, current.tenantId);
    if (existing.id !== current.roleId || existing.key !== "tenant_admin") {
      throw new ForbiddenException(
        "O departamento favorito do onboarding só pode ser definido no próprio perfil Administrador.",
      );
    }
    const department = await this.prisma.department.findFirst({
      where: { id: dto.departmentId, tenantId: current.tenantId, active: true },
      select: { id: true },
    });
    if (!department) throw new NotFoundException("Departamento não encontrado.");

    const connections = await this.prisma.messagingConnection.findMany({
      where: {
        tenantId: current.tenantId,
        providerType: "EVOLUTION",
        archivedAt: null,
      },
      orderBy: { name: "asc" },
      select: {
        id: true,
        departments: {
          where: { department: { active: true } },
          select: { departmentId: true },
        },
      },
    });
    const chatScopes = connections.flatMap((connection) => {
      const departmentIds = [...new Set(connection.departments.map((item) => item.departmentId))];
      if (departmentIds.length === 0) return [];
      return [
        {
          connectionId: connection.id,
          departmentIds,
          favoriteDepartmentId: departmentIds.includes(department.id) ? department.id : null,
        },
      ];
    });
    if (!chatScopes.some((scope) => scope.favoriteDepartmentId === department.id)) {
      throw new BadRequestException(
        "O departamento favorito precisa estar vinculado a uma instância do Chat.",
      );
    }
    const departmentIds = [...new Set(chatScopes.flatMap((scope) => scope.departmentIds))];
    const metadata =
      existing.metadata &&
      typeof existing.metadata === "object" &&
      !Array.isArray(existing.metadata)
        ? existing.metadata
        : {};
    const role = await this.prisma.role.update({
      where: { id: existing.id },
      data: {
        metadata: JSON.parse(
          JSON.stringify({
            ...metadata,
            connectionIds: chatScopes.map((scope) => scope.connectionId),
            departmentIds,
            chatScopes,
            onboardingFavoriteDepartmentId: department.id,
          }),
        ),
      },
      include: { permissions: true },
    });
    return this.serialize(role);
  }

  @Delete("roles/:id")
  @RequirePermissions("roles.delete")
  async remove(
    @Param("id") id: string,
    @Body() dto: ConfirmDeletionDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM "roles" WHERE id = ${id} AND "tenantId" = ${current.tenantId} FOR UPDATE`,
      );
      const impact = await this.buildDeletionPreview(id, current.tenantId, tx);
      if (impact.snapshotToken !== dto.snapshotToken) {
        return {
          status: "changed" as const,
          impact,
          message: "Os vínculos do perfil mudaram. Revise os dados antes de confirmar novamente.",
        };
      }
      if (impact.blockedReason) throw new BadRequestException(impact.blockedReason);
      await tx.userInvitation.deleteMany({ where: { tenantId: current.tenantId, roleId: id } });
      await tx.role.delete({ where: { id } });
      return { status: "deleted" as const };
    });
  }

  private async buildDeletionPreview(
    id: string,
    tenantId: string,
    db: Pick<PrismaService, "role" | "tenantMembership" | "userInvitation"> = this.prisma,
  ): Promise<DeletionImpactPreview> {
    const role = await db.role.findFirst({
      where: { id, tenantId },
      include: { permissions: true },
    });
    if (!role) throw new NotFoundException("Role não encontrada.");
    this.assertAdministratorRoleProtected(role);
    const [memberships, invitations] = await Promise.all([
      db.tenantMembership.findMany({
        where: { tenantId, roleId: id },
        orderBy: { createdAt: "asc" },
        take: 11,
        select: { id: true, presentationName: true, user: { select: { email: true } } },
      }),
      db.userInvitation.findMany({
        where: { tenantId, roleId: id },
        orderBy: { createdAt: "asc" },
        take: 11,
        select: { id: true, email: true, status: true },
      }),
    ]);
    const memberCount = await db.tenantMembership.count({ where: { tenantId, roleId: id } });
    const invitationCount = await db.userInvitation.count({ where: { tenantId, roleId: id } });
    const snapshotToken = deletionSnapshot({
      id: role.id,
      updatedAt: role.updatedAt,
      memberCount,
      membershipIds: memberships.map((item) => item.id),
      invitationCount,
      invitationIds: invitations.map((item) => item.id),
    });
    const blockedReason = memberCount
      ? "Este perfil não pode ser excluído porque possui atendentes vinculados. O banco exige que todo atendente tenha um perfil de acesso."
      : undefined;
    return {
      snapshotToken,
      title: "Excluir Perfil?",
      prompt: blockedReason
        ? "Desvincule ou atribua outro perfil aos atendentes antes de excluir este registro."
        : `Deseja realmente excluir o perfil "${role.name}"?`,
      record: { name: role.name, identifiers: [] },
      dependencies: [
        {
          id: "memberships",
          label: "Atendentes vinculados",
          count: memberCount,
          operation: "unlink",
          operationLabel: memberCount
            ? "Bloqueiam a exclusão porque roleId é obrigatório no banco."
            : "Nenhum atendente será afetado.",
          items: memberships.slice(0, 10).map((item) => ({
            id: item.id,
            label: item.presentationName || item.user.email,
            description: item.user.email,
          })),
          hasMore: memberCount > 10,
        },
      ],
      consequences: [
        {
          id: "permissions",
          text: memberCount
            ? "Este perfil não pode ser excluído enquanto houver atendentes vinculados."
            : "Ao excluir este perfil, o vínculo dos atendentes com este perfil será removido. Os atendentes não serão excluídos.",
          irreversible: true,
        },
      ],
      confirmation: { level: "standard", confirmLabel: "Excluir" },
      blockedReason,
    };
  }

  private async findRoleOrThrow(id: string, tenantId: string) {
    const role = await this.prisma.role.findFirst({
      where: { id, tenantId },
      include: { permissions: true },
    });
    if (!role) throw new NotFoundException("Role não encontrada.");
    return role;
  }

  private async assertCentralPermissionScope(permissionIds: string[], current: AuthenticatedUser) {
    if (!permissionIds.some(isCentralPermission)) return;
    if (
      current.portalAccessId ||
      current.impersonationSessionId ||
      current.parentSessionId ||
      !(await isRegisteredRootTenant(this.prisma, current.tenantId))
    )
      throw new ForbiddenException("Central é exclusiva da raiz Trixus.");
    if (!permissionIds.includes(CENTRAL_ACCESS))
      throw new BadRequestException("Ative o acesso à Central antes de liberar suas ações.");
  }

  private assertPermissions(permissionIds: string[]) {
    const invalid = permissionIds.find((permissionId) => !isPermissionKey(permissionId));
    if (invalid) throw new BadRequestException(`Permission invalida: ${invalid}`);
  }

  private assertCanGrantPermissions(
    permissionIds: string[],
    current: AuthenticatedUser,
    existingPermissionIds: string[] = [],
  ) {
    const changedCentral = [
      ...permissionIds.filter((id) => !existingPermissionIds.includes(id)),
      ...existingPermissionIds.filter((id) => !permissionIds.includes(id)),
    ].filter(isCentralPermission);
    if (
      changedCentral.some(
        (id) => !(current.permissions as readonly string[] | undefined)?.includes(id),
      )
    )
      throw new ForbiddenException(
        "Você não pode alterar uma permissão da Central que não possui.",
      );
    if (current.roleKey === "tenant_admin") return;
    const granted = new Set<string>(
      normalizePermissionIds(current.assignedPermissionIds ?? current.permissions ?? []),
    );
    const requested = new Set(permissionIds);
    const existing = new Set(existingPermissionIds);
    const changed = [
      ...permissionIds.filter((permissionId) => !existing.has(permissionId)),
      ...existingPermissionIds.filter((permissionId) => !requested.has(permissionId)),
    ];
    const forbidden = changed.find((permissionId) => !granted.has(permissionId));
    if (forbidden) {
      throw new ForbiddenException(
        "Você não pode adicionar ou remover uma permissão que não possui.",
      );
    }
  }

  private assertPermissionDependencies(permissionIds: string[]) {
    const requested = new Set(permissionIds);
    for (const [readPermission, childPermissions] of Object.entries(PERMISSION_DEPENDENCIES)) {
      if (requested.has(readPermission)) continue;
      const child = childPermissions.find((permissionId) => requested.has(permissionId));
      if (child) {
        throw new BadRequestException(
          `A permissão ${readPermission} é obrigatória para habilitar ${child}.`,
        );
      }
    }
  }

  private async assertMetadataScope(
    metadata: unknown,
    current: AuthenticatedUser,
    existingMetadata?: unknown,
  ) {
    if (metadata === undefined) return;
    if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
      throw new BadRequestException("Configuração do perfil inválida.");
    }
    const requestedMetadata = metadata as {
      connectionIds?: unknown;
      departmentIds?: unknown;
      chatScopes?: unknown;
    };
    const existing = (existingMetadata ?? {}) as {
      connectionIds?: unknown;
      departmentIds?: unknown;
      chatScopes?: unknown;
    };
    await this.assertScopeIds(
      {
        requestedValue: requestedMetadata.connectionIds,
        existingValue: existing.connectionIds,
        allowedIds: current.connectionIds,
        label: "instâncias",
        count: (ids) =>
          this.prisma.messagingConnection.count({
            where: { tenantId: current.tenantId, id: { in: ids }, archivedAt: null },
          }),
      },
      current,
    );
    await this.assertScopeIds(
      {
        requestedValue: requestedMetadata.departmentIds,
        existingValue: existing.departmentIds,
        allowedIds: current.chatDepartmentIds,
        label: "departamentos",
        count: (ids) =>
          this.prisma.department.count({
            where: { tenantId: current.tenantId, id: { in: ids }, active: true },
          }),
      },
      current,
    );
    await this.assertChatScopes(requestedMetadata.chatScopes, existing.chatScopes, current);
    if (
      requestedMetadata.chatScopes === undefined &&
      requestedMetadata.connectionIds !== undefined
    ) {
      await this.assertLegacyConnectionDepartments(requestedMetadata, existing, current);
    }
  }

  private async assertChatScopes(
    requestedValue: unknown,
    existingValue: unknown,
    current: AuthenticatedUser,
  ) {
    if (requestedValue === undefined) return;
    if (!Array.isArray(requestedValue)) {
      throw new BadRequestException("Visualização do atendimento inválida.");
    }
    for (const item of requestedValue) {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        throw new BadRequestException("Visualização do atendimento inválida.");
      }
      const raw = item as Record<string, unknown>;
      if (
        typeof raw.connectionId !== "string" ||
        !Array.isArray(raw.departmentIds) ||
        raw.departmentIds.some((id) => typeof id !== "string") ||
        !(
          raw.favoriteDepartmentId === null ||
          raw.favoriteDepartmentId === undefined ||
          typeof raw.favoriteDepartmentId === "string"
        )
      ) {
        throw new BadRequestException("Visualização do atendimento inválida.");
      }
      if (
        typeof raw.favoriteDepartmentId === "string" &&
        !raw.departmentIds.includes(raw.favoriteDepartmentId)
      ) {
        throw new BadRequestException("O departamento favorito precisa estar liberado.");
      }
    }
    const parse = (value: unknown) =>
      roleChatScopes({ key: "custom", metadata: { chatScopes: value } });
    const requested = parse(requestedValue);
    if (requested.length !== requestedValue.length) {
      throw new BadRequestException("Visualização do atendimento inválida.");
    }
    if (requested.some((scope) => scope.departmentIds.length === 0)) {
      throw new BadRequestException(
        "Cada instância habilitada deve possuir pelo menos um departamento liberado.",
      );
    }
    const connectionIds = requested.map((scope) => scope.connectionId);
    if (new Set(connectionIds).size !== connectionIds.length) {
      throw new BadRequestException("Cada instância pode aparecer apenas uma vez no perfil.");
    }
    for (const scope of requested) {
      const linked = await this.prisma.departmentConnection.count({
        where: {
          tenantId: current.tenantId,
          connectionId: scope.connectionId,
          departmentId: { in: scope.departmentIds },
          department: { active: true },
          connection: { archivedAt: null },
        },
      });
      if (linked !== new Set(scope.departmentIds).size) {
        throw new BadRequestException(
          "Há um departamento que não está vinculado à instância selecionada.",
        );
      }
    }
    if (current.roleKey === "tenant_admin") return;
    const currentScopes =
      current.chatScopes ??
      (current.connectionIds ?? []).map((connectionId) => ({
        connectionId,
        departmentIds: current.chatDepartmentIds ?? [],
        favoriteDepartmentId: null,
      }));
    const allowedPairs = new Set(
      currentScopes.flatMap((scope) =>
        scope.departmentIds.map((departmentId) => `${scope.connectionId}:${departmentId}`),
      ),
    );
    const existingPairs = new Set(
      parse(existingValue).flatMap((scope) =>
        scope.departmentIds.map((departmentId) => `${scope.connectionId}:${departmentId}`),
      ),
    );
    const requestedPairs = new Set(
      requested.flatMap((scope) =>
        scope.departmentIds.map((departmentId) => `${scope.connectionId}:${departmentId}`),
      ),
    );
    const changed = [
      ...[...requestedPairs].filter((pair) => !existingPairs.has(pair)),
      ...[...existingPairs].filter((pair) => !requestedPairs.has(pair)),
    ];
    if (changed.some((pair) => !allowedPairs.has(pair))) {
      throw new ForbiddenException(
        "Você não pode alterar uma visualização fora do seu próprio escopo.",
      );
    }
  }

  private async assertLegacyConnectionDepartments(
    metadata: { connectionIds?: unknown; departmentIds?: unknown },
    existingMetadata: { connectionIds?: unknown; departmentIds?: unknown },
    current: AuthenticatedUser,
  ) {
    if (!Array.isArray(metadata.connectionIds)) return;
    const connectionIds = [
      ...new Set(metadata.connectionIds.filter((id): id is string => typeof id === "string")),
    ];
    if (connectionIds.length === 0) return;
    const departmentIds = Array.isArray(metadata.departmentIds)
      ? [...new Set(metadata.departmentIds.filter((id): id is string => typeof id === "string"))]
      : [];
    const existingConnectionIds = Array.isArray(existingMetadata.connectionIds)
      ? new Set(existingMetadata.connectionIds.filter((id): id is string => typeof id === "string"))
      : new Set<string>();
    const existingDepartmentIds = Array.isArray(existingMetadata.departmentIds)
      ? new Set(existingMetadata.departmentIds.filter((id): id is string => typeof id === "string"))
      : new Set<string>();
    const preservesLegacyScope =
      existingConnectionIds.size === connectionIds.length &&
      connectionIds.every((id) => existingConnectionIds.has(id)) &&
      existingDepartmentIds.size === departmentIds.length &&
      departmentIds.every((id) => existingDepartmentIds.has(id));
    if (preservesLegacyScope) return;
    if (departmentIds.length === 0) {
      throw new BadRequestException(
        "Cada instância habilitada deve possuir pelo menos um departamento liberado.",
      );
    }
    for (const connectionId of connectionIds) {
      const linked = await this.prisma.departmentConnection.count({
        where: {
          tenantId: current.tenantId,
          connectionId,
          departmentId: { in: departmentIds },
          department: { active: true },
          connection: { archivedAt: null },
        },
      });
      if (linked === 0) {
        throw new BadRequestException(
          "Cada instância habilitada deve possuir pelo menos um departamento vinculado e liberado.",
        );
      }
    }
  }

  private async assertScopeIds(
    input: {
      requestedValue: unknown;
      existingValue: unknown;
      allowedIds: string[] | null | undefined;
      label: string;
      count: (ids: string[]) => Promise<number>;
    },
    current: AuthenticatedUser,
  ) {
    if (input.requestedValue === undefined) return;
    if (
      !Array.isArray(input.requestedValue) ||
      input.requestedValue.some((id) => typeof id !== "string")
    ) {
      throw new BadRequestException(`Escopo de ${input.label} inválido.`);
    }
    const requested = [...new Set(input.requestedValue as string[])];
    const existing = new Set(
      Array.isArray(input.existingValue)
        ? input.existingValue.filter((id): id is string => typeof id === "string")
        : [],
    );
    const added = requested.filter((id) => !existing.has(id));
    if (added.length && (await input.count(added)) !== added.length) {
      throw new BadRequestException(
        input.label === "instâncias"
          ? "Instância inexistente para esta organização."
          : "Departamento inexistente para esta organização.",
      );
    }
    if (current.roleKey === "tenant_admin") return;
    const requestedSet = new Set(requested);
    const changed = [
      ...requested.filter((id) => !existing.has(id)),
      ...[...existing].filter((id) => !requestedSet.has(id)),
    ];
    const allowed = new Set(input.allowedIds ?? []);
    if (changed.some((id) => !allowed.has(id))) {
      throw new ForbiddenException(
        input.label === "instâncias"
          ? "Você não pode adicionar ou remover uma instância fora do seu escopo."
          : "Você não pode adicionar ou remover um departamento fora do seu escopo.",
      );
    }
  }

  private assertAdministratorRoleProtected(role: { key: string; name: string }) {
    if (role.key === "tenant_admin" || normalizeRoleName(role.name) === "administrador") {
      throw new BadRequestException("O perfil Administrador é reservado e não pode ser alterado.");
    }
  }

  private async assertEnabledModulePermissions(
    permissionIds: string[],
    tenantId: string,
    existingPermissionIds: string[] = [],
  ) {
    if (!this.entitlements) {
      throw new Error("PlanEntitlementService não foi configurado para RolesController.");
    }
    const { features } = await this.entitlements.getEntitlements(tenantId);
    const existingPermissions = new Set(existingPermissionIds);
    if (
      permissionIds.some(
        (permission) =>
          !existingPermissions.has(permission) &&
          !chatModulePermissionAllowed(permission, features),
      )
    ) {
      throw new BadRequestException("O módulo Chat está desabilitado para esta organização.");
    }
    const disabledModule = (
      [
        ["campaigns", features.chat, "Campanhas do Chat"],
        ["tickets", features.tickets, "Chamados"],
      ] as const
    ).find(
      ([prefix, enabled]) =>
        !enabled && permissionIds.some((permissionId) => permissionId.startsWith(`${prefix}.`)),
    );
    if (disabledModule) {
      throw new BadRequestException(
        `O módulo ${disabledModule[2]} está desabilitado para esta organização.`,
      );
    }
  }

  private async ensurePermissions(tx: Prisma.TransactionClient, permissionIds: string[]) {
    await Promise.all(
      [...new Set(permissionIds)].map((permissionId) =>
        tx.permission.upsert({
          where: { id: permissionId },
          update: {},
          create: { id: permissionId, description: permissionId },
        }),
      ),
    );
  }

  private async ensureNameAvailable(
    tx: Prisma.TransactionClient,
    tenantId: string,
    name: string,
    excludeRoleId?: string,
  ) {
    const normalizedName = normalizeRoleName(name);
    const roles = await tx.role.findMany({
      where: { tenantId },
      select: { id: true, name: true },
    });
    const duplicate = roles.find(
      (role) => role.id !== excludeRoleId && normalizeRoleName(role.name) === normalizedName,
    );
    if (duplicate) {
      throw new BadRequestException("Já existe um perfil de acesso com este nome.");
    }
  }

  private serialize(role: {
    id: string;
    tenantId: string;
    key: string;
    name: string;
    description: string | null;
    metadata: unknown;
    system: boolean;
    active: boolean;
    createdAt: Date;
    updatedAt: Date;
    permissions: Array<{ permissionId: string }>;
  }) {
    return {
      id: role.id,
      tenantId: role.tenantId,
      key: role.key,
      name: role.name,
      description: role.description,
      metadata: role.metadata,
      system: role.system,
      active: role.active,
      createdAt: role.createdAt.toISOString(),
      updatedAt: role.updatedAt.toISOString(),
      permissionIds: normalizePermissionIds(
        role.permissions.map((permission) => permission.permissionId),
      ),
    };
  }
}

const PERMISSION_DEPENDENCIES: Record<string, readonly string[]> = {
  "dashboard.read": ["dashboard.create", "dashboard.update", "dashboard.delete"],
  "users.read": ["users.create", "users.update", "users.delete"],
  "departments.read": ["departments.create", "departments.update", "departments.delete"],
  "roles.read": ["roles.create", "roles.update", "roles.delete"],
  "contacts.read": [
    "contacts.create",
    "contacts.update",
    "contacts.delete",
    "contacts.additional_fields.read",
  ],
  "conversations.read": [
    "conversations.assign",
    "messages.send",
    "chat.phone.read",
    "chat.messages.delete",
    "chat.messages.edit",
    "chat.agent_name.show",
    "chat.conversations.view_all_active",
    "chat.bulk_actions.execute",
    "conversations.export",
  ],
  "leads.read": [],
  "connections.read": ["connections.create", "connections.update", "connections.delete"],
  "groups.read": ["groups.create", "groups.update", "groups.leave"],
  "chat.tags.read": ["chat.tags.create", "chat.tags.update", "chat.tags.delete"],
  "chat.quick_replies.read": [
    "chat.quick_replies.create",
    "chat.quick_replies.update",
    "chat.quick_replies.delete",
  ],
  "automations.read": ["automations.create", "automations.update", "automations.delete"],
  "tickets.read": ["tickets.create", "tickets.update", "tickets.delete"],
  "campaigns.read": ["campaigns.create", "campaigns.update", "campaigns.delete"],
  "schedules.read": ["schedules.create", "schedules.update", "schedules.delete"],
  "bot_flows.read": ["bot_flows.create", "bot_flows.update", "bot_flows.delete"],
  "ai_agents.read": ["ai_agents.create", "ai_agents.update", "ai_agents.delete"],
};

const LEGACY_PERMISSION_REPLACEMENTS: Record<string, readonly string[]> = {
  "chat.audio.send": ["messages.send"],
  "chat.contacts.create": ["contacts.read", "contacts.create"],
  "chat.contacts.edit": ["contacts.read", "contacts.update"],
  "chat.contacts.read": ["contacts.read"],
  "chat.contacts.block": ["conversations.read", "contacts.read", "contacts.update"],
  "chat.customer_link.edit": ["contacts.read", "contacts.update"],
  "chat.tickets.create": ["tickets.read", "tickets.create"],
  "conversations.manage": ["messages.send", "conversations.assign"],
};

function normalizePermissionIds(permissionIds: readonly string[]) {
  return [
    ...new Set(
      permissionIds.flatMap(
        (permissionId) => LEGACY_PERMISSION_REPLACEMENTS[permissionId] ?? [permissionId],
      ),
    ),
  ];
}

function normalizeRoleName(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("pt-BR");
}
