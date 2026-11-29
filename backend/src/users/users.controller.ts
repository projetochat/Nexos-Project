import { companyPlan } from "./company-plan";
import {
  assertOwnChatPreferences,
  ownChatPreferenceOptions,
  parseChatDepartmentPreferences,
} from "./chat-department-preferences";
import { membershipRoutingReferenceCount } from "../conversations/membership-routing-references.participant";
import {
  readProtocolDefaultsRestoreState,
  protocolDefaultsRestoreMetadata,
} from "./protocol-defaults-restore";
import { strictDto } from "../common/dto-validation";
import { UpdateMembershipVacationDto } from "./dto/update-membership-vacation.dto";
import { saveMembershipVacationConfiguration } from "../conversations/membership-vacation-configuration.participant";
import {
  canAssignAdministratorProfile,
  assertOriginalAdministratorActor,
  claimOriginalTenantAdministrator,
  readOriginalAdministratorMembershipId,
} from "../auth/original-tenant-administrator";
import {
  advanceProtocolSequence,
  migrateProtocolGlobalFloor,
  readProtocolSequenceState,
  readAvailableProtocolSequenceState,
  protocolAdvanceUnavailableReason,
} from "../common/protocol-advance";
import { readTenantMenu, saveTenantMenu } from "./menu-configuration";
import { moduleAwarePermissions } from "../auth/effective-permissions";
import {
  materializeTenantTechnicalEmail,
  updateTenantTimezone,
} from "../control/tenant-identity-settings.participant";
import { appendPlatformAudit } from "../control/audit-append.participant";
import { preserveChatMembershipAuthorship } from "../conversations/membership-authorship.participant";
import {
  preserveTicketHistoryActor,
  ticketAuthorshipSnapshotOperations,
} from "../tickets/membership-authorship.participant";
import { campaignAuthorshipSnapshotOperation } from "../campaigns/membership-authorship.participant";
import { detachMembershipNotifications } from "../notifications/membership-reference.participant";
import { readControlPolicy } from "../control/control-policy";
import {
  BadRequestException,
  ConflictException,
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
  Optional,
} from "@nestjs/common";
import { createHash, randomBytes } from "crypto";
import { compare, hash } from "bcryptjs";
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsIn,
  ValidateBy,
  IsEmail,
  IsOptional,
  IsString,
  IsTimeZone,
  Matches,
  Max,
  Min,
  MaxLength,
  MinLength,
} from "class-validator";
import { CurrentUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import type { AuthenticatedUser } from "../auth/auth.types";
import { RequirePermissions, RequireAnyPermission } from "../auth/permissions.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";
import { isRegisteredRootTenant } from "../auth/root-tenant-registry";
import { effectiveCentralPermissions, isCentralPermission } from "../auth/central-permissions";
import { effectivePermissions } from "../auth/effective-permissions";
import { roleChatDepartmentIds, roleConnectionIds } from "../auth/connection-access";
import {
  ConversationStatus,
  Prisma,
  ProtocolFormat,
  ProtocolModule,
  ProtocolReset,
} from "../generated/prisma";
import {
  changedDeletion,
  ConfirmDeletionDto,
  deletionSnapshot,
  type DeletionImpactPreview,
} from "../common/deletion-impact";
import {
  lockProtocolModule,
  defaultProtocolConfig,
  effectiveProtocolReset,
  storedProtocolReset,
  type EffectiveProtocolReset,
  previewNextProtocol,
  type ProtocolNumberingConfig,
} from "../common/protocol-numbering";
import { PrismaService } from "../prisma/prisma.service";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { CreateUserDto } from "./dto/create-user.dto";
import { UpdateUserDto } from "./dto/update-user.dto";
import { RealtimeService } from "../realtime/realtime.service";
import {
  REGISTRATION_CASE_KEYS,
  type RegistrationCaseKey,
  normalizeRegistrationText,
  registrationCaseSnapshot,
  updateRegistrationCase,
} from "../common/registration-case";

class CreateInvitationDto {
  @IsEmail()
  email!: string;

  @IsString()
  roleId!: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  departmentIds?: string[];

  @IsOptional()
  @IsString()
  name?: string;
}

class UpdateMyProfileDto {
  @IsOptional()
  @IsBoolean()
  keepSidebarCollapsed?: boolean;

  @IsOptional()
  @IsString()
  @Matches(/^#[0-9A-Fa-f]{6}$/)
  chatBubbleColor?: string | null;

  @IsOptional()
  @IsString()
  @Matches(/^#[0-9A-Fa-f]{6}$/)
  chatBubbleTextColor?: string | null;

  @IsOptional()
  @IsString()
  @Matches(/^#[0-9A-Fa-f]{6}$/)
  customerBubbleColor?: string | null;

  @IsOptional()
  @IsString()
  @Matches(/^#[0-9A-Fa-f]{6}$/)
  customerBubbleTextColor?: string | null;

  @IsOptional()
  @IsString()
  @Matches(/^#[0-9A-Fa-f]{6}$/)
  chatBackgroundColor?: string | null;

  @IsOptional()
  @IsIn(["IMAGE", "COLOR"])
  chatBackgroundMode?: "IMAGE" | "COLOR";

  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3_000_000)
  avatarUrl?: string | null;

  @IsOptional()
  @IsString()
  currentPassword?: string;

  @IsOptional()
  @IsString()
  @MinLength(6)
  @MaxLength(72)
  newPassword?: string;
}

class UpdateCompanySettingsDto {
  @IsTimeZone()
  timezone!: string;
}

export class RestoreProtocolDefaultsDto {
  @IsEnum(ProtocolModule)
  module!: ProtocolModule;
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  expectedPeriodKey!: string;
  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  expectedSequenceState!: string;
}

export class UpdateProtocolSettingsDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2147483647)
  nextSequence?: number;
  @IsOptional()
  @IsBoolean()
  confirmSequenceAdvance?: boolean;
  @IsOptional()
  @IsString()
  @MaxLength(32)
  expectedPeriodKey?: string;
  @IsOptional()
  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  expectedSequenceState?: string;
  @IsOptional()
  @IsInt()
  @IsIn([2, 4])
  yearDigits?: 2 | 4;
  @IsEnum(ProtocolModule)
  module!: ProtocolModule;

  @IsEnum(ProtocolFormat)
  format!: ProtocolFormat;

  @IsInt()
  @Min(2)
  @Max(10)
  digits!: number;

  @ValidateBy({
    name: "isSupportedProtocolReset",
    validator: {
      validate: (value, args) =>
        value === "DAILY"
          ? (args?.object as UpdateProtocolSettingsDto).format === ProtocolFormat.DATE_SEQUENCE
          : Object.values(ProtocolReset).includes(value),
      defaultMessage: () => "Reinício de protocolo inválido para o formato selecionado.",
    },
  })
  reset!: EffectiveProtocolReset;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  customPattern?: string | null;

  @IsOptional()
  @IsBoolean()
  confirmChange?: boolean;
}

class UpdateTenantMenuDto {
  @IsInt() @Min(0) expectedRevision!: number;
  @IsOptional() configuration!: unknown;
}

class UpdateRegistrationCaseDto {
  @IsIn(REGISTRATION_CASE_KEYS)
  key!: RegistrationCaseKey;

  @IsBoolean()
  enabled!: boolean;

  @IsOptional()
  @IsBoolean()
  confirmExistingConversion?: boolean;
}

type MembershipWithRelations = {
  id: string;
  tenantId: string;
  userId: string;
  status: string;
  presentationName?: string | null;
  lastAccessAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
  user: {
    id: string;
    email: string;
    passwordHash: string;
    avatarUrl?: string | null;
    keepSidebarCollapsed: boolean;
    chatBubbleColor?: string | null;
    chatBubbleTextColor?: string | null;
    customerBubbleColor?: string | null;
    customerBubbleTextColor?: string | null;
    chatBackgroundColor?: string | null;
    chatBackgroundMode: string;
    status: string;
    platformRole: string;
  };
  role: {
    id: string;
    key: string;
    name: string;
  };
  departments: Array<{
    department: {
      id: string;
      name: string;
      description: string | null;
      color: string;
      active: boolean;
    };
  }>;
};

@Controller()
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(PlanEntitlementService) private readonly entitlements: PlanEntitlementService,
    @Optional() @Inject(RealtimeService) private readonly realtime?: RealtimeService,
  ) {}

  @Get("me")
  @UseGuards(PermissionsGuard)
  async me(@CurrentUser() current: AuthenticatedUser) {
    const membership = await this.prisma.tenantMembership.findUniqueOrThrow({
      where: { id: current.membershipId },
      include: {
        user: true,
        tenant: true,
        role: { include: { permissions: { select: { permissionId: true } } } },
        departments: { include: { department: true } },
      },
    });
    const contextualPermissions = await moduleAwarePermissions(
      this.prisma,
      membership.tenantId,
      membership.tenant.featureOverrides,
      membership.role,
      membership.id,
    );
    const permissions =
      current.portalAccessId || current.impersonationSessionId || current.parentSessionId
        ? contextualPermissions.filter((p) => !isCentralPermission(p))
        : contextualPermissions;

    return {
      user: {
        id: membership.user.id,
        email: membership.user.email,
        name: membership.presentationName?.trim() || membership.user.email,
        avatarUrl: membership.user.avatarUrl,
        keepSidebarCollapsed: membership.user.keepSidebarCollapsed,
        chatBubbleColor: membership.user.chatBubbleColor,
        chatBubbleTextColor: membership.user.chatBubbleTextColor,
        customerBubbleColor: membership.user.customerBubbleColor,
        customerBubbleTextColor: membership.user.customerBubbleTextColor,
        chatBackgroundColor: membership.user.chatBackgroundColor,
        chatBackgroundMode: membership.user.chatBackgroundMode,
        roleId: membership.roleId,
        roleKey: membership.role.key,
        roleName: membership.role.name,
        platformRole: membership.user.platformRole,
      },
      tenant: {
        id: membership.tenant.id,
        slug: membership.tenant.slug,
        name: membership.tenant.name,
      },
      departments: membership.departments.map((item) => this.serializeDepartment(item.department)),
      permissions,
      capabilities: {
        canAssignAdministratorProfile: await canAssignAdministratorProfile(this.prisma, current),
        originalAdministratorMembershipId: await readOriginalAdministratorMembershipId(
          this.prisma,
          current.tenantId,
        ),
        canEditAdministratorEmail: await isRegisteredRootTenant(this.prisma, current.tenantId),
        canManageTenant:
          permissions.includes("users.create") || permissions.includes("users.update"),
        canOperateInbox: permissions.some((permission) => permission.startsWith("chat.")),
      },
    };
  }

  @Get("me/chat-department-preferences")
  @UseGuards(PermissionsGuard)
  async myChatDepartmentPreferences(@CurrentUser() current: AuthenticatedUser) {
    assertOwnChatPreferences(current);
    await this.entitlements.assertFeature(current.tenantId, "chat");
    return this.prisma.$transaction((tx) => ownChatPreferenceOptions(tx, current));
  }

  @Patch("me/chat-department-preferences")
  @UseGuards(PermissionsGuard)
  async saveMyChatDepartmentPreferences(
    @Body() body: unknown,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    assertOwnChatPreferences(current);
    const preferences = parseChatDepartmentPreferences(body);
    await this.entitlements.assertFeature(current.tenantId, "chat");
    return this.prisma.$transaction(async (tx) => {
      // Serialize concurrent saves of this member's preferences (no global user setting).
      await tx.$queryRaw(Prisma.sql`SELECT id FROM tenants WHERE id=${current.tenantId} FOR SHARE`);
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM tenant_memberships WHERE id=${current.membershipId} AND "tenantId"=${current.tenantId} FOR UPDATE`,
      );
      const options = await ownChatPreferenceOptions(tx, current);
      for (const preference of preferences) {
        if (
          !options.some(
            (option) =>
              option.id === preference.connectionId &&
              option.departments.some((department) => department.id === preference.departmentId),
          )
        )
          throw new BadRequestException(
            "Departamento inativo ou não autorizado para esta instância. Recarregue as opções.",
          );
      }
      await tx.membershipChatDepartmentPreference.deleteMany({
        where: { tenantId: current.tenantId, membershipId: current.membershipId },
      });
      if (preferences.length)
        await tx.membershipChatDepartmentPreference.createMany({
          data: preferences.map((preference) => ({
            ...preference,
            tenantId: current.tenantId,
            membershipId: current.membershipId,
          })),
        });
      await appendPlatformAudit(tx, {
        data: {
          actorUserId: current.userId,
          actorPlatformRole: current.platformRole,
          action: "chat.department_preferences.updated",
          targetType: "TenantMembership",
          targetId: current.membershipId,
          tenantId: current.tenantId,
          metadataJson: { preferences },
        },
      });
      return ownChatPreferenceOptions(tx, current);
    });
  }

  @Patch("me/profile")
  @UseGuards(PermissionsGuard)
  async updateMyProfile(
    @Body() dto: UpdateMyProfileDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    const avatarUrl = normalizeAvatarUrl(dto.avatarUrl);
    const membership = await this.prisma.tenantMembership.findUniqueOrThrow({
      where: { id: current.membershipId },
      include: {
        user: true,
        tenant: true,
        role: true,
        departments: { include: { department: true } },
      },
    });
    if (dto.name !== undefined) {
      if (
        current.impersonationSessionId ||
        current.roleKey !== "tenant_admin" ||
        membership.role.key !== "tenant_admin"
      ) {
        throw new ForbiddenException(
          "Somente o Administrador da tenant pode alterar o próprio nome.",
        );
      }
      if (!dto.name.trim()) throw new BadRequestException("Informe o nome.");
    }
    if (dto.newPassword) {
      assertBcryptPasswordLength(dto.newPassword);
      if (!dto.currentPassword) throw new BadRequestException("Informe a senha atual.");
      assertBcryptPasswordLength(dto.currentPassword);
      const validPassword = await compare(dto.currentPassword, membership.user.passwordHash);
      if (!validPassword) throw new BadRequestException("Senha atual invalida.");
      if (dto.newPassword === dto.currentPassword) {
        throw new BadRequestException("A nova senha deve ser diferente da senha atual.");
      }
    }
    const passwordHash = dto.newPassword ? await hash(dto.newPassword, 12) : undefined;
    const effectiveBackgroundMode = dto.chatBackgroundMode ?? membership.user.chatBackgroundMode;
    const effectiveBackgroundColor =
      dto.chatBackgroundColor === undefined
        ? membership.user.chatBackgroundColor
        : normalizeChatColor(dto.chatBackgroundColor);
    if (effectiveBackgroundMode === "COLOR" && !effectiveBackgroundColor) {
      throw new BadRequestException(
        "Informe uma cor de fundo antes de selecionar o modo de cor sólida.",
      );
    }
    await this.prisma.$transaction(async (tx) => {
      if (dto.name !== undefined) {
        await tx.tenantMembership.update({
          where: { id: membership.id },
          data: { presentationName: dto.name.trim() },
        });
      }

      await tx.user.update({
        where: { id: membership.userId },
        data: {
          ...(dto.avatarUrl !== undefined ? { avatarUrl } : {}),
          ...(dto.keepSidebarCollapsed !== undefined
            ? { keepSidebarCollapsed: dto.keepSidebarCollapsed }
            : {}),
          ...(dto.chatBubbleColor !== undefined
            ? { chatBubbleColor: normalizeChatColor(dto.chatBubbleColor) }
            : {}),
          ...(dto.chatBubbleTextColor !== undefined
            ? { chatBubbleTextColor: normalizeChatColor(dto.chatBubbleTextColor) }
            : {}),
          ...(dto.customerBubbleColor !== undefined
            ? { customerBubbleColor: normalizeChatColor(dto.customerBubbleColor) }
            : {}),
          ...(dto.customerBubbleTextColor !== undefined
            ? { customerBubbleTextColor: normalizeChatColor(dto.customerBubbleTextColor) }
            : {}),
          ...(dto.chatBackgroundColor !== undefined
            ? { chatBackgroundColor: normalizeChatColor(dto.chatBackgroundColor) }
            : {}),
          ...(dto.chatBackgroundMode !== undefined
            ? { chatBackgroundMode: dto.chatBackgroundMode }
            : {}),
          ...(passwordHash ? { passwordHash } : {}),
        },
      });
      if (passwordHash) {
        await tx.authSession.updateMany({
          where: { userId: membership.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
    });
    const updated = await this.prisma.tenantMembership.findUniqueOrThrow({
      where: { id: current.membershipId },
      include: { user: true, role: true, departments: { include: { department: true } } },
    });
    return this.serializeMembership(updated);
  }

  @Get("company")
  @UseGuards(PermissionsGuard)
  @RequirePermissions("settings.manage")
  async company(@CurrentUser() current: AuthenticatedUser) {
    await assertOriginalAdministratorActor(this.prisma, current);
    const tenant = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: current.tenantId },
      include: {
        users: {
          where: { status: "ACTIVE" },
          orderBy: { createdAt: "asc" },
          include: { user: true, role: true },
        },
      },
    });
    const originalMembershipId = await readOriginalAdministratorMembershipId(
      this.prisma,
      current.tenantId,
    );
    const administrator = tenant.users.find((membership) => membership.id === originalMembershipId);
    const administratorEmail = tenant.technicalEmail ?? administrator?.user.email ?? null;

    // Consolida cadastros legados: após a primeira leitura, o e-mail deixa de depender da sessão.
    if (!tenant.technicalEmail && administratorEmail) {
      await materializeTenantTechnicalEmail(this.prisma, tenant.id, administratorEmail);
    }

    return {
      name: tenant.name,
      legalName: tenant.legalName,
      document: tenant.document,
      timezone: tenant.timezone,
      locale: tenant.locale,
      responsibleName: administrator?.presentationName ?? null,
      canManageCompanySettings: current.roleKey === "tenant_admin",
    };
  }

  /** Read-only preflight projection; unlike GET company this never materializes technical e-mail. */
  @Get("company/timezone")
  @UseGuards(PermissionsGuard)
  @RequirePermissions("settings.manage")
  async companyTimezone(@CurrentUser() current: AuthenticatedUser) {
    if (current.impersonationSessionId) {
      throw new ForbiddenException("A empresa não pode ser alterada durante uma impersonação.");
    }
    return this.prisma.tenant.findUniqueOrThrow({
      where: { id: current.tenantId },
      select: { timezone: true },
    });
  }

  @Patch("company")
  @UseGuards(PermissionsGuard)
  @RequirePermissions("settings.manage")
  async updateCompany(
    @Body() dto: UpdateCompanySettingsDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    await assertOriginalAdministratorActor(this.prisma, current);
    if (current.impersonationSessionId) {
      throw new ForbiddenException("A empresa não pode ser alterada durante uma impersonação.");
    }
    return updateTenantTimezone(this.prisma, current.tenantId, dto.timezone);
  }

  @Get("company/menu")
  @UseGuards(PermissionsGuard)
  tenantMenu(@CurrentUser() current: AuthenticatedUser) {
    return readTenantMenu(this.prisma, current);
  }

  @Patch("company/menu")
  @UseGuards(PermissionsGuard)
  @RequirePermissions("settings.manage")
  updateTenantMenu(@Body() dto: UpdateTenantMenuDto, @CurrentUser() current: AuthenticatedUser) {
    return saveTenantMenu(this.prisma, current, dto.expectedRevision, dto.configuration);
  }

  @Get("company/registration-case")
  @UseGuards(PermissionsGuard)
  @RequirePermissions("settings.manage")
  registrationCase(@CurrentUser() current: AuthenticatedUser) {
    return registrationCaseSnapshot(this.prisma, current.tenantId);
  }

  @Patch("company/registration-case")
  @UseGuards(PermissionsGuard)
  @RequirePermissions("settings.manage")
  updateRegistrationCase(
    @Body() dto: UpdateRegistrationCaseDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return updateRegistrationCase(this.prisma, current.tenantId, dto);
  }

  @Get("company/protocols")
  @UseGuards(PermissionsGuard)
  @RequireAnyPermission("chat.configure", "tickets.configure")
  async protocolSettings(@CurrentUser() current: AuthenticatedUser) {
    const { features } = await this.entitlements.getEntitlements(current.tenantId);
    const saved = await this.prisma.tenantProtocolConfiguration.findMany({
      where: { tenantId: current.tenantId },
    });
    return Promise.all(
      [ProtocolModule.CHAT, ProtocolModule.TICKET]
        .filter(
          (module) =>
            features[module === ProtocolModule.CHAT ? "chat" : "tickets"] &&
            (current.permissions ?? []).includes(
              module === ProtocolModule.CHAT ? "chat.configure" : "tickets.configure",
            ),
        )
        .map(async (module) => {
          const row = saved.find((item) => item.module === module);
          const config: ProtocolNumberingConfig = row
            ? {
                module,
                format: row.format,
                digits: row.digits,
                yearDigits: row.yearDigits === 2 ? 2 : 4,
                reset: effectiveProtocolReset(row.format, row.reset),
                customPattern: row.customPattern,
              }
            : defaultProtocolConfig(module);
          return {
            ...config,
            restoreDefaults: features[module === ProtocolModule.CHAT ? "chat" : "tickets"]
              ? await protocolDefaultsRestoreMetadata(this.prisma, current.tenantId, module)
              : { unavailableReason: "O módulo não está disponível para restauração." },
            ...(features[module === ProtocolModule.CHAT ? "chat" : "tickets"] &&
            !protocolAdvanceUnavailableReason(config)
              ? await readAvailableProtocolSequenceState(this.prisma, current.tenantId, config)
              : {
                  preview: await previewNextProtocol(this.prisma, current.tenantId, config),
                  sequenceAdvanceUnavailableReason: protocolAdvanceUnavailableReason(config),
                }),
          };
        }),
    );
  }

  @Post("company/protocols/restore-defaults")
  @UseGuards(PermissionsGuard)
  @RequireAnyPermission("chat.configure", "tickets.configure")
  async restoreProtocolDefaults(
    @Body() dto: RestoreProtocolDefaultsDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    if (
      !(current.permissions ?? []).includes(
        dto.module === ProtocolModule.CHAT ? "chat.configure" : "tickets.configure",
      )
    )
      throw new ForbiddenException("Sem acesso às configurações deste módulo.");
    if (!current.tenantId || !Object.values(ProtocolModule).includes(dto.module))
      throw new BadRequestException("Módulo de numeração inválido.");
    if (
      typeof dto.expectedSequenceState !== "string" ||
      !/^[a-f0-9]{64}$/.test(dto.expectedSequenceState) ||
      typeof dto.expectedPeriodKey !== "string" ||
      !dto.expectedPeriodKey.length ||
      dto.expectedPeriodKey.length > 32
    )
      throw new BadRequestException(
        "Atualize a configuração antes de restaurar o formato da numeração.",
      );
    return this.prisma.$transaction(async (tx) => {
      await lockProtocolModule(tx, current.tenantId, dto.module);
      await this.entitlements.assertFeature(
        current.tenantId,
        dto.module === ProtocolModule.CHAT ? "chat" : "tickets",
      );
      const at = new Date();
      const before = await readProtocolDefaultsRestoreState(tx, current.tenantId, dto.module, at);
      if (
        dto.expectedPeriodKey !== before.expectedPeriodKey ||
        dto.expectedSequenceState !== before.expectedSequenceState
      )
        throw new ConflictException(
          "A configuração ou sequência mudou. Atualize antes de restaurar o formato.",
        );
      const floor = await migrateProtocolGlobalFloor(
        tx,
        current.tenantId,
        dto.module,
        before.floor,
      );
      const config = defaultProtocolConfig(dto.module);
      const module = config.module;
      const data = {
        format: config.format,
        digits: config.digits,
        yearDigits: config.yearDigits ?? 4,
        reset: storedProtocolReset(config.format, config.reset),
        customPattern: config.customPattern,
      };
      await tx.tenantProtocolConfiguration.upsert({
        where: { tenantId_module: { tenantId: current.tenantId, module } },
        create: { tenantId: current.tenantId, module, ...data },
        update: data,
      });
      await appendPlatformAudit(tx, {
        data: {
          actorUserId: current.userId,
          actorPlatformRole: current.platformRole,
          tenantId: current.tenantId,
          action: "protocol.configuration_defaults_restored",
          targetType: "TenantProtocolConfiguration",
          targetId: dto.module,
          metadataJson: {
            module: dto.module,
            before: { ...before.configuration, yearDigits: before.configuration.yearDigits ?? 4 },
            after: { ...config, yearDigits: config.yearDigits ?? 4 },
            previousPeriodKey: before.expectedPeriodKey,
            previousNextSequence: before.previousNextSequence,
            nextSequence: floor + 1,
            preservedSequences: true,
          },
        },
      });
      return {
        ...config,
        ...(await readProtocolSequenceState(tx, current.tenantId, config, at)),
        restoreDefaults: await protocolDefaultsRestoreMetadata(tx, current.tenantId, dto.module),
        confirmationRequired: false,
      };
    });
  }

  @Patch("company/protocols")
  @UseGuards(PermissionsGuard)
  @RequireAnyPermission("chat.configure", "tickets.configure")
  async updateProtocolSettings(
    @Body() dto: UpdateProtocolSettingsDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    if (
      !(current.permissions ?? []).includes(
        dto.module === ProtocolModule.CHAT ? "chat.configure" : "tickets.configure",
      )
    )
      throw new ForbiddenException("Sem acesso às configurações deste módulo.");
    return this.prisma.$transaction(async (tx) => {
      await lockProtocolModule(tx, current.tenantId, dto.module);
      return this.updateProtocolSettingsLocked(dto, current, tx);
    });
  }

  private async updateProtocolSettingsLocked(
    dto: UpdateProtocolSettingsDto,
    current: AuthenticatedUser,
    tx: Prisma.TransactionClient,
  ) {
    if (dto.reset === "DAILY" && dto.format !== ProtocolFormat.DATE_SEQUENCE) {
      throw new BadRequestException(
        "O reinício diário está disponível somente no formato de data completa.",
      );
    }
    const customPattern = dto.customPattern?.trim() || null;
    if (dto.format === ProtocolFormat.CUSTOM && !customPattern?.includes("{SEQ}")) {
      throw new BadRequestException("O formato personalizado deve conter {SEQ}.");
    }
    const existing = await tx.tenantProtocolConfiguration.findUnique({
      where: { tenantId_module: { tenantId: current.tenantId, module: dto.module } },
    });
    const reset = effectiveProtocolReset(dto.format, dto.reset);
    const next = {
      format: dto.format,
      digits: dto.digits,
      yearDigits: dto.yearDigits ?? (existing?.yearDigits === 2 ? (2 as const) : (4 as const)),
      reset: storedProtocolReset(dto.format, dto.reset),
      customPattern: dto.format === ProtocolFormat.CUSTOM ? customPattern : null,
    };
    const currentConfig = existing ?? defaultProtocolConfig(dto.module);
    const changed =
      currentConfig.format !== next.format ||
      currentConfig.digits !== next.digits ||
      (currentConfig.yearDigits ?? 4) !== next.yearDigits ||
      effectiveProtocolReset(currentConfig.format, currentConfig.reset) !== reset ||
      currentConfig.customPattern !== next.customPattern;
    if (dto.nextSequence !== undefined) {
      if (changed)
        throw new BadRequestException("Salve a configuração antes de avançar a sequência.");
      await this.entitlements.assertFeature(
        current.tenantId,
        dto.module === ProtocolModule.CHAT ? "chat" : "tickets",
      );
      const config: ProtocolNumberingConfig = { module: dto.module, ...next, reset };
      {
        const result = await advanceProtocolSequence(tx, current.tenantId, config, {
          ...dto,
          nextSequence: dto.nextSequence!,
        });
        await appendPlatformAudit(tx, {
          data: {
            actorUserId: current.userId,
            actorPlatformRole: current.platformRole,
            tenantId: current.tenantId,
            action: "protocol.sequence_advanced",
            targetType: "ProtocolSequenceCounter",
            targetId: `${dto.module}:${result.sequencePeriodKey}`,
            metadataJson: {
              module: dto.module,
              periodKey: result.sequencePeriodKey,
              previousNextSequence: result.previousNextSequence,
              nextSequence: result.nextSequence,
              irreversible: true,
            },
          },
        });
        return { ...config, ...result, confirmationRequired: false };
      }
    }
    if (
      dto.confirmSequenceAdvance !== undefined ||
      dto.expectedPeriodKey !== undefined ||
      dto.expectedSequenceState !== undefined
    )
      throw new BadRequestException("Informe o próximo número para avançar a sequência.");
    const protocolAlreadyUsed = changed
      ? dto.module === ProtocolModule.CHAT
        ? (await tx.conversation.count({
            where: { tenantId: current.tenantId, protocol: { not: null } },
          })) > 0
        : (await tx.ticket.count({
            where: { tenantId: current.tenantId },
          })) > 0
      : false;
    if (protocolAlreadyUsed && !dto.confirmChange) {
      return {
        confirmationRequired: true,
        message:
          "Protocolos antigos permanecerão inalterados. Somente os novos usarão o novo padrão.",
      };
    }
    const saved = await tx.tenantProtocolConfiguration.upsert({
      where: { tenantId_module: { tenantId: current.tenantId, module: dto.module } },
      create: { tenantId: current.tenantId, module: dto.module, ...next },
      update: next,
    });
    const config: ProtocolNumberingConfig = { module: saved.module, ...next, reset };
    return {
      ...config,
      confirmationRequired: false,
      preview: await previewNextProtocol(tx, current.tenantId, config),
    };
  }

  @Get("company/plan")
  @UseGuards(PermissionsGuard)
  @RequirePermissions("settings.manage")
  async plan(@CurrentUser() current: AuthenticatedUser) {
    await assertOriginalAdministratorActor(this.prisma, current);
    return companyPlan(this.prisma, this.entitlements, current.tenantId);
  }

  @Get("company/financial")
  @UseGuards(PermissionsGuard)
  @RequirePermissions("settings.manage")
  async financial(@CurrentUser() current: AuthenticatedUser) {
    await assertOriginalAdministratorActor(this.prisma, current);
    const invoices = await this.prisma.invoice.findMany({
      where: { tenantId: current.tenantId },
      orderBy: [{ dueAt: "desc" }, { createdAt: "desc" }],
      include: { subscription: { include: { plan: true } } },
    });

    return invoices.map((invoice) => ({
      paymentId: invoice.number,
      subscriptionId: invoice.subscriptionId,
      service: invoice.subscription.plan.name,
      referenceAt: invoice.dueAt,
      paidAt: invoice.paidAt,
      amountCents: invoice.totalCents,
      currency: invoice.currency,
      status: invoice.status,
    }));
  }

  @Get("users")
  @UseGuards(PermissionsGuard)
  @RequirePermissions("users.read")
  async list(@CurrentUser() current: AuthenticatedUser) {
    const memberships = await this.prisma.tenantMembership.findMany({
      where: { tenantId: current.tenantId, role: { key: { not: "customer_portal" } } },
      orderBy: { presentationName: "asc" },
      include: {
        user: true,
        role: true,
        vacationPlan: { select: { enabled: true } },
        departments: { include: { department: true } },
      },
    });

    return memberships
      .sort((left, right) => {
        if (left.role.key === "tenant_admin") return -1;
        if (right.role.key === "tenant_admin") return 1;
        return (left.presentationName ?? "").localeCompare(right.presentationName ?? "", "pt-BR", {
          sensitivity: "base",
        });
      })
      .map((membership) => ({
        ...this.serializeMembership(membership),
        vacationEnabled: membership.vacationPlan?.enabled ?? false,
      }));
  }

  @Get("users/:id")
  @UseGuards(PermissionsGuard)
  @RequirePermissions("users.read")
  async findOne(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    const membership = await this.findMembershipOrThrow(id, current.tenantId);
    return this.serializeMembership(membership);
  }

  @Get("users/:id/vacation")
  @UseGuards(PermissionsGuard)
  @RequirePermissions("users.read")
  async vacationConfiguration(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    await this.findMembershipOrThrow(id, current.tenantId);
    await this.entitlements.assertFeature(current.tenantId, "chat");
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>(
        Prisma.sql`SELECT id FROM tenant_memberships WHERE "tenantId"=${current.tenantId} AND id=${id} FOR SHARE`,
      );
      if (!locked.length) throw new NotFoundException("Atendente não encontrado.");
      const [plan] = await tx.$queryRaw<
        Array<{
          enabled: boolean;
          startsAt: Date;
          endsAt: Date;
          substituteMembershipId: string | null;
          redirectNewConversations: boolean;
          preservePreferredSignature: boolean;
          version: number;
        }>
      >(
        Prisma.sql`SELECT enabled,"startsAt","endsAt","substituteMembershipId","redirectNewConversations","preservePreferredSignature",version FROM membership_vacation_plans WHERE "tenantId"=${current.tenantId} AND "membershipId"=${id}`,
      );
      const members = await tx.tenantMembership.findMany({
        where: {
          tenantId: current.tenantId,
          id: { not: id },
          status: "ACTIVE",
          user: { status: "ACTIVE" },
          role: {
            active: true,
            OR: [
              { key: "tenant_admin" },
              { permissions: { some: { permissionId: "messages.send" } } },
            ],
          },
        },
        select: { id: true, presentationName: true, user: { select: { email: true } } },
        orderBy: { presentationName: "asc" },
      });
      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: current.tenantId },
        select: { timezone: true },
      });
      return {
        timezone: tenant.timezone,
        ...(plan ?? {
          enabled: false,
          startsAt: null,
          endsAt: null,
          substituteMembershipId: null,
          redirectNewConversations: true,
          preservePreferredSignature: false,
          version: 0,
        }),
        members: members.map((member) => ({
          id: member.id,
          name: member.presentationName || member.user.email,
        })),
      };
    });
  }

  @Patch("users/:id/vacation")
  @UseGuards(PermissionsGuard)
  @RequirePermissions("users.update")
  async updateVacationConfiguration(
    @Param("id") id: string,
    @Body(strictDto(UpdateMembershipVacationDto)) dto: UpdateMembershipVacationDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    await this.entitlements.assertFeature(current.tenantId, "chat");
    return this.prisma.$transaction(async (tx) => {
      // Same tenant-first order as the existing Identity membership writer.
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM tenants WHERE id=${current.tenantId} FOR UPDATE`,
      );
      const membership = await this.findMembershipOrThrow(id, current.tenantId, tx);
      await this.assertMembershipEditable(tx, membership, current);
      return saveMembershipVacationConfiguration(tx, current.tenantId, id, current.membershipId, {
        ...dto,
        startsAt: dto.enabled && dto.startsAt ? new Date(dto.startsAt) : null,
        endsAt: dto.enabled && dto.endsAt ? new Date(dto.endsAt) : null,
        substituteMembershipId: dto.substituteMembershipId ?? null,
      });
    });
  }

  @Post("users")
  @UseGuards(PermissionsGuard)
  @RequirePermissions("users.create")
  async create(@Body() dto: CreateUserDto, @CurrentUser() current: AuthenticatedUser) {
    assertBcryptPasswordLength(dto.password);
    const roleId = dto.roleId ?? (await this.defaultRoleId(current.tenantId));
    await this.assertAssignableRole(roleId, current);
    await this.assertDepartmentsInTenant(dto.departmentIds ?? [], current.tenantId);

    const passwordHash = await hash(dto.password, 12);
    const email = dto.email.toLowerCase().trim();
    const avatarUrl = normalizeAvatarUrl(dto.avatarUrl);

    const membership = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM "tenants" WHERE id = ${current.tenantId} FOR UPDATE`,
      );
      await this.assertAssignableRole(roleId, current, tx, true);
      const presentationName = await normalizeRegistrationText(
        tx,
        current.tenantId,
        "attendants",
        dto.name,
      );
      await this.assertNameAvailable(tx, current.tenantId, presentationName);
      await this.entitlements.assertTenantOperational(current.tenantId);
      const membershipStatus = dto.membershipStatus ?? "ACTIVE";
      const control = await readControlPolicy(tx, current.tenantId);
      const commercialContract = control
        ? { compositionSnapshot: control.composition }
        : await tx.tenantSubscription.findFirst({
            where: {
              tenantId: current.tenantId,
              status: { in: ["TRIALING", "ACTIVE", "PAST_DUE", "SUSPENDED"] },
            },
            orderBy: { createdAt: "desc" },
            select: { compositionSnapshot: true },
          });
      if (membershipStatus === "ACTIVE" && commercialContract?.compositionSnapshot == null) {
        await this.entitlements.assertWithinLimit(
          current.tenantId,
          "maxUsers",
          await tx.tenantMembership.count({
            where: { tenantId: current.tenantId, status: "ACTIVE", user: { status: "ACTIVE" } },
          }),
        );
      }
      let user = await tx.user.findUnique({ where: { email } });
      if (user) {
        const existing = await tx.tenantMembership.findUnique({
          where: { tenantId_userId: { tenantId: current.tenantId, userId: user.id } },
        });
        if (existing) throw new BadRequestException("Usuário já pertence a este tenant.");
        const deletedOrphan = await tx.user.deleteMany({
          where: {
            id: user.id,
            platformRole: "USER",
            memberships: { none: {} },
          },
        });
        if (deletedOrphan.count === 0) {
          throw new BadRequestException(
            "E-mail já vinculado a uma conta existente. Utilize o fluxo de convite ou vínculo.",
          );
        }
        user = null;
      }
      if (!user) {
        user = await tx.user.create({
          data: {
            email,

            passwordHash,
            ...(dto.avatarUrl !== undefined ? { avatarUrl } : {}),
          },
        });
      }

      const created = await tx.tenantMembership.create({
        data: {
          tenantId: current.tenantId,
          userId: user.id,
          roleId,
          status: membershipStatus,
          presentationName,
        },
      });
      await this.replaceDepartments(tx, current.tenantId, created.id, dto.departmentIds ?? []);
      return tx.tenantMembership.findUniqueOrThrow({
        where: { id: created.id },
        include: { user: true, role: true, departments: { include: { department: true } } },
      });
    });

    return this.serializeMembership(membership);
  }

  @Patch("users/:id")
  @UseGuards(PermissionsGuard)
  @RequirePermissions("users.update")
  async update(
    @Param("id") id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.updateMembership(id, dto, current);
  }

  private async updateMembership(
    id: string,
    dto: UpdateUserDto,
    current: AuthenticatedUser,
    reactivationOnly = false,
  ) {
    if (dto.password) assertBcryptPasswordLength(dto.password);
    const existing = await this.findMembershipOrThrow(id, current.tenantId);
    await this.assertMembershipEditable(this.prisma, existing, current);
    await this.assertAdministratorEmailChange(this.prisma, existing, dto, current);
    const ownCredentialsValidated = await this.assertOriginalSelfCredentialChange(
      existing,
      dto,
      current,
    );
    this.assertPlatformIdentityProtected(existing, ownCredentialsValidated ? {} : dto);
    await this.assertCentralAccountAuthority(this.prisma, existing.roleId, dto, current);
    this.assertSelfAccessPreserved(existing, dto, current);
    if (dto.roleId && dto.roleId !== existing.roleId)
      await this.assertAssignableRole(dto.roleId, current);
    if (dto.departmentIds)
      await this.assertDepartmentsInTenant(dto.departmentIds, current.tenantId);
    const avatarUrl = normalizeAvatarUrl(dto.avatarUrl);

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM "tenants" WHERE id = ${current.tenantId} FOR UPDATE`,
      );
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM "users" WHERE id = ${existing.userId} FOR UPDATE`,
      );
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM "tenant_memberships" WHERE id = ${existing.id} AND "tenantId" = ${current.tenantId} FOR UPDATE`,
      );
      const latest = await this.findMembershipOrThrow(id, current.tenantId, tx);
      await this.assertMembershipEditable(tx, latest, current);
      await this.assertAdministratorEmailChange(tx, latest, dto, current);
      const ownCredentialsValidated = await this.assertOriginalSelfCredentialChange(
        latest,
        dto,
        current,
      );
      this.assertPlatformIdentityProtected(latest, ownCredentialsValidated ? {} : dto);
      await this.assertCentralAccountAuthority(tx, latest.roleId, dto, current);
      if (dto.roleId && dto.roleId !== latest.roleId)
        await this.assertAssignableRole(dto.roleId, current, tx, true);
      this.assertSelfAccessPreserved(latest, dto, current);
      const reactivating =
        (latest.status !== "ACTIVE" && dto.membershipStatus === "ACTIVE") ||
        (latest.user.status === "DISABLED" && dto.status === "ACTIVE");
      if (reactivationOnly && !reactivating) return latest;
      const authorizationChanged =
        (dto.roleId !== undefined && dto.roleId !== latest.roleId) ||
        (dto.membershipStatus !== undefined && dto.membershipStatus !== latest.status) ||
        (dto.status !== undefined && dto.status !== latest.user.status);
      if (dto.name !== undefined) {
        const presentationName = await normalizeRegistrationText(
          tx,
          current.tenantId,
          "attendants",
          dto.name,
        );
        await this.assertNameAvailable(tx, current.tenantId, presentationName, existing.id);
      }
      const otherMembership = await tx.tenantMembership.findFirst({
        where: { userId: latest.userId, tenantId: { not: current.tenantId } },
        select: { id: true },
      });
      const changesSharedGlobalIdentity =
        Boolean(otherMembership) &&
        !ownCredentialsValidated &&
        (dto.password !== undefined ||
          (dto.email !== undefined && dto.email.toLowerCase().trim() !== latest.user.email) ||
          (dto.status !== undefined && dto.status !== latest.user.status) ||
          (dto.avatarUrl !== undefined && avatarUrl !== (latest.user.avatarUrl ?? null)));
      if (changesSharedGlobalIdentity) {
        throw new BadRequestException(
          "Esta conta pertence a mais de uma empresa. Credenciais e dados globais só podem ser alterados pelo próprio usuário.",
        );
      }
      const userData = {
        email: dto.email?.toLowerCase().trim(),
        passwordHash: dto.password ? await hash(dto.password, 12) : undefined,
        status: dto.status,
        ...(dto.avatarUrl !== undefined ? { avatarUrl } : {}),
      };
      if (Object.values(userData).some((value) => value !== undefined)) {
        await tx.user.update({
          where: { id: existing.userId },
          data: userData,
        });
      }
      await tx.tenantMembership.update({
        where: { id: existing.id },
        data: {
          roleId: dto.roleId,
          status: dto.membershipStatus,
          ...(dto.name !== undefined
            ? {
                presentationName: await normalizeRegistrationText(
                  tx,
                  current.tenantId,
                  "attendants",
                  dto.name,
                ),
              }
            : {}),
        },
      });
      if (dto.departmentIds) {
        await this.replaceDepartments(tx, current.tenantId, existing.id, dto.departmentIds);
      }
      if (dto.vacation) {
        await this.entitlements.assertFeature(current.tenantId, "chat");
        await saveMembershipVacationConfiguration(
          tx,
          current.tenantId,
          existing.id,
          current.membershipId,
          {
            ...dto.vacation,
            startsAt:
              dto.vacation.enabled && dto.vacation.startsAt
                ? new Date(dto.vacation.startsAt)
                : null,
            endsAt:
              dto.vacation.enabled && dto.vacation.endsAt ? new Date(dto.vacation.endsAt) : null,
            substituteMembershipId: dto.vacation.substituteMembershipId ?? null,
          },
        );
      }
      const credentialChanged =
        Boolean(dto.password) ||
        (dto.email !== undefined && dto.email.toLowerCase().trim() !== latest.user.email);
      if (authorizationChanged || credentialChanged) {
        await tx.authSession.updateMany({
          where:
            credentialChanged || (dto.status !== undefined && dto.status !== "ACTIVE")
              ? { userId: latest.userId, revokedAt: null }
              : {
                  tenantId: current.tenantId,
                  membershipId: existing.id,
                  revokedAt: null,
                },
          data: { revokedAt: new Date() },
        });
      }
      const membership = await tx.tenantMembership.findUniqueOrThrow({
        where: { id: existing.id },
        include: { user: true, role: true, departments: { include: { department: true } } },
      });
      return { membership, authorizationChanged: authorizationChanged || credentialChanged };
    });
    if ("authorizationChanged" in result && result.authorizationChanged) {
      this.publishAuthorizationChanged(existing.id, "membership.updated");
    }
    return this.serializeMembership("membership" in result ? result.membership : result);
  }

  @Patch("users/:id/activate")
  @UseGuards(PermissionsGuard)
  @RequirePermissions("users.update")
  activate(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.updateMembership(
      id,
      { membershipStatus: "ACTIVE", status: "ACTIVE" },
      current,
      true,
    );
  }

  @Patch("users/:id/deactivate")
  @UseGuards(PermissionsGuard)
  @RequirePermissions("users.delete")
  deactivate(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.setMembershipStatus(id, current, "DISABLED");
  }

  @Get("users/:id/deletion-preview")
  @UseGuards(PermissionsGuard)
  @RequirePermissions("users.delete")
  deletionPreview(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.membershipDeletionImpact(id, current);
  }

  @Delete("users/:id")
  @UseGuards(PermissionsGuard)
  @RequirePermissions("users.delete")
  async remove(
    @Param("id") id: string,
    @Body() dto: ConfirmDeletionDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    const initial = await this.membershipDeletionImpact(id, current);
    if (initial.snapshotToken !== dto.snapshotToken) return changedDeletion(initial);
    if (initial.blockedReason) throw new BadRequestException(initial.blockedReason);

    const result = await this.prisma.$transaction(async (tx) => {
      if (await isRegisteredRootTenant(tx, current.tenantId))
        await tx.$queryRaw(
          Prisma.sql`SELECT id FROM "tenants" WHERE id = ${current.tenantId} FOR UPDATE`,
        );
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM "tenant_memberships" WHERE id = ${id} AND "tenantId" = ${current.tenantId} FOR UPDATE`,
      );
      const latest = await this.membershipDeletionImpact(id, current, tx);
      if (latest.snapshotToken !== dto.snapshotToken) return changedDeletion(latest);
      if (latest.blockedReason) throw new BadRequestException(latest.blockedReason);

      const membership = await this.findMembershipOrThrow(id, current.tenantId, tx);
      await this.assertCentralAccountAuthority(
        tx,
        membership.roleId,
        { membershipStatus: "DISABLED" },
        current,
      );
      const authorName = membership.presentationName?.trim() || membership.user.email;
      const { authoredMessages, assignedConversations } = await preserveChatMembershipAuthorship(
        tx,
        {
          tenantId: current.tenantId,
          membershipId: id,
          authorName,
        },
      );
      const ticketHistorySnapshots = await preserveTicketHistoryActor(tx, {
        tenantId: current.tenantId,
        membershipId: id,
        snapshot: {
          membershipId: membership.id,
          userId: membership.userId,
          name: authorName,
          email: membership.user.email,
        },
      });
      await detachMembershipNotifications(tx, { tenantId: current.tenantId, membershipId: id });
      await Promise.all([
        ...ticketAuthorshipSnapshotOperations(tx, {
          tenantId: current.tenantId,
          membershipId: id,
          authorName,
        }),
        campaignAuthorshipSnapshotOperation(tx, {
          tenantId: current.tenantId,
          membershipId: id,
          authorName,
        }),
      ]);
      await tx.tenantMembership.delete({ where: { id: membership.id } });
      const deletedGlobalUser = await tx.user.deleteMany({
        where: {
          id: membership.userId,
          platformRole: "USER",
          memberships: { none: {} },
          customerPortalAccesses: { none: {} },
          NOT: {
            email: {
              in: (
                await tx.userInvitation.findMany({
                  where: {
                    email: membership.user.email,
                    status: "PENDING",
                    expiresAt: { gt: new Date() },
                  },
                  select: { email: true },
                })
              ).map((i) => i.email),
            },
          },
        },
      });
      await appendPlatformAudit(tx, {
        data: {
          actorUserId: current.userId,
          actorPlatformRole: current.platformRole,
          action: "tenant_membership.deleted",
          targetType: "TenantMembership",
          targetId: membership.id,
          tenantId: current.tenantId,
          metadataJson: {
            membership: {
              id: membership.id,
              userId: membership.userId,
              name: authorName,
              email: membership.user.email,
              roleId: membership.role.id,
              roleKey: membership.role.key,
              roleName: membership.role.name,
              status: membership.status,
              createdAt: membership.createdAt.toISOString(),
            },
            preservedAuthorship: {
              conversationNames: assignedConversations.count,
              messageNames: authoredMessages.count,
              ticketHistorySnapshots,
            },
            globalUserDeleted: deletedGlobalUser.count === 1,
            dependencies: latest.dependencies.map(({ id: dependencyId, count }) => ({
              id: dependencyId,
              count,
            })),
          },
        },
      });
      return { status: "deleted" as const };
    });
    if (result.status === "deleted") {
      this.publishAuthorizationChanged(id, "membership.deleted");
    }
    return result;
  }

  @Get("user-invitations")
  @UseGuards(PermissionsGuard)
  @RequirePermissions("users.read")
  async listInvitations(@CurrentUser() current: AuthenticatedUser) {
    const invitations = await this.prisma.userInvitation.findMany({
      where: { tenantId: current.tenantId },
      include: { role: true },
      orderBy: { createdAt: "desc" },
    });
    return invitations.map((invitation) => ({
      id: invitation.id,
      email: invitation.email,
      role: { id: invitation.role.id, key: invitation.role.key, name: invitation.role.name },
      departmentIds: invitation.departmentIds,
      status: invitation.status.toLowerCase(),
      expiresAt: invitation.expiresAt,
      acceptedAt: invitation.acceptedAt,
      revokedAt: invitation.revokedAt,
      createdAt: invitation.createdAt,
    }));
  }

  @Post("user-invitations")
  @UseGuards(PermissionsGuard)
  @RequirePermissions("users.create")
  async createInvitation(
    @Body() dto: CreateInvitationDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    await this.assertAssignableRole(dto.roleId, current);
    await this.assertDepartmentsInTenant(dto.departmentIds ?? [], current.tenantId);
    const token = randomBytes(32).toString("base64url");
    const email = dto.email.toLowerCase().trim();
    const invitation = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM "tenants" WHERE id=${current.tenantId} FOR UPDATE`,
      );
      await this.assertAssignableRole(dto.roleId, current, tx, true);
      await tx.userInvitation.updateMany({
        where: { tenantId: current.tenantId, email, status: "PENDING" },
        data: { status: "REVOKED", revokedAt: new Date() },
      });
      return tx.userInvitation.create({
        data: {
          tenantId: current.tenantId,
          email,
          roleId: dto.roleId,
          departmentIds: dto.departmentIds ?? [],
          tokenHash: hashToken(token),
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60_000),
          invitedByMembershipId: current.membershipId,
        },
      });
    });
    return {
      id: invitation.id,
      email: invitation.email,
      status: invitation.status.toLowerCase(),
      expiresAt: invitation.expiresAt,
      ...(exposeLocalTokens()
        ? { acceptUrl: `${tenantAppUrl()}/login?invite=${token}` }
        : { delivery: "provider_required" }),
    };
  }

  @Patch("user-invitations/:id/revoke")
  @UseGuards(PermissionsGuard)
  @RequirePermissions("users.update")
  async revokeInvitation(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    await this.prisma.userInvitation.updateMany({
      where: { id, tenantId: current.tenantId, status: "PENDING" },
      data: { status: "REVOKED", revokedAt: new Date() },
    });
    return { ok: true };
  }

  private async setMembershipStatus(
    id: string,
    current: AuthenticatedUser,
    status: "ACTIVE" | "DISABLED",
  ) {
    const membership = await this.findMembershipOrThrow(id, current.tenantId);
    await this.assertMasterMembershipProtected(membership);
    await this.assertCentralAccountAuthority(
      this.prisma,
      membership.roleId,
      { membershipStatus: status },
      current,
    );
    if (status !== "ACTIVE") {
      this.assertSelfAccessPreserved(membership, { membershipStatus: status }, current);
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      if (await isRegisteredRootTenant(tx, current.tenantId)) {
        await tx.$queryRaw(
          Prisma.sql`SELECT id FROM "tenants" WHERE id = ${current.tenantId} FOR UPDATE`,
        );
        const latest = await this.findMembershipOrThrow(id, current.tenantId, tx);
        await this.assertCentralAccountAuthority(
          tx,
          latest.roleId,
          { membershipStatus: status },
          current,
        );
      }
      const saved = await tx.tenantMembership.update({
        where: { id: membership.id },
        data: { status },
        include: { user: true, role: true, departments: { include: { department: true } } },
      });
      if (status !== membership.status) {
        await tx.authSession.updateMany({
          where: {
            tenantId: current.tenantId,
            membershipId: membership.id,
            revokedAt: null,
          },
          data: { revokedAt: new Date() },
        });
      }
      return saved;
    });
    if (status !== membership.status) {
      this.publishAuthorizationChanged(membership.id, "membership.status.updated");
    }
    return this.serializeMembership(updated);
  }

  private async membershipDeletionImpact(
    id: string,
    current: AuthenticatedUser,
    db: PrismaService | Prisma.TransactionClient = this.prisma,
  ): Promise<DeletionImpactPreview> {
    const membership = await this.findMembershipOrThrow(id, current.tenantId, db);
    const [
      openConversations,
      assignedConversations,
      authoredMessages,
      ticketHistory,
      createdTickets,
      ticketComments,
      requestedApprovals,
      ticketAttachments,
      createdCampaigns,
      otherMemberships,
      routingReferences,
    ] = await Promise.all([
      db.conversation.count({
        where: {
          tenantId: current.tenantId,
          assignedMembershipId: membership.id,
          status: ConversationStatus.EM_ANDAMENTO,
          archivedAt: null,
        },
      }),
      db.conversation.count({
        where: { tenantId: current.tenantId, assignedMembershipId: membership.id },
      }),
      db.message.count({
        where: { tenantId: current.tenantId, authorMembershipId: membership.id },
      }),
      db.ticketHistory.count({
        where: { tenantId: current.tenantId, actorMembershipId: membership.id },
      }),
      db.ticket.count({
        where: { tenantId: current.tenantId, createdByMembershipId: membership.id },
      }),
      db.ticketComment.count({
        where: { tenantId: current.tenantId, authorMembershipId: membership.id },
      }),
      db.ticketApproval.count({
        where: { tenantId: current.tenantId, requestedByMembershipId: membership.id },
      }),
      db.ticketAttachment.count({
        where: { tenantId: current.tenantId, uploadedByMembershipId: membership.id },
      }),
      db.campaign.count({
        where: { tenantId: current.tenantId, createdByMembershipId: membership.id },
      }),
      db.tenantMembership.count({
        where: { userId: membership.userId, id: { not: membership.id } },
      }),
      membershipRoutingReferenceCount(db, current.tenantId, membership.id),
    ]);
    const historicalAuthorshipCount =
      createdTickets + ticketComments + requestedApprovals + ticketAttachments + createdCampaigns;
    const name = membership.presentationName?.trim() || membership.user.email;
    const originalId = await readOriginalAdministratorMembershipId(db, current.tenantId);
    const blockedReason =
      membership.id === originalId && current.membershipId !== originalId
        ? "O administrador master não pode ser excluído por outro administrador."
        : membership.role.key === "tenant_admin" && current.roleKey !== "tenant_admin"
          ? "Somente administradores podem excluir outro administrador."
          : membership.id === current.membershipId || membership.userId === current.userId
            ? "Você não pode excluir o próprio acesso."
            : openConversations > 0
              ? `Este atendente possui ${openConversations} conversa(s) em andamento. Transfira ou encerre os atendimentos antes de excluir.`
              : routingReferences > 0
                ? "Este atendente possui regras ou histórico de distribuição. Inative o acesso para preservar essas referências."
                : undefined;
    const dependencies = [
      {
        id: "routing-references",
        label: "Regras e histórico de distribuição",
        count: routingReferences,
        operation: "reassign" as const,
        operationLabel: "Preservados; inative o acesso em vez de excluir",
      },
      {
        id: "open-conversations",
        label: "Conversas em andamento",
        count: openConversations,
        operation: "reassign" as const,
        operationLabel: "Devem ser transferidas ou encerradas antes da exclusão",
      },
      {
        id: "assigned-conversations",
        label: "Conversas atribuídas",
        count: assignedConversations,
        operation: "unlink" as const,
        operationLabel: "Serão preservadas e ficarão sem atendente",
      },
      {
        id: "authored-messages",
        label: "Mensagens enviadas",
        count: authoredMessages,
        operation: "unlink" as const,
        operationLabel: "Serão preservadas com o nome do autor",
      },
      {
        id: "ticket-history",
        label: "Históricos de chamados",
        count: ticketHistory,
        operation: "unlink" as const,
        operationLabel: "Serão preservados com snapshot mínimo do autor",
      },
      {
        id: "historical-authorship",
        label: "Registros com autoria histórica",
        count: historicalAuthorshipCount,
        operation: "unlink" as const,
        operationLabel: "Serão preservados com o nome original do autor",
      },
    ];
    return {
      snapshotToken: deletionSnapshot({
        membershipId: membership.id,
        updatedAt: membership.updatedAt,
        openConversations,
        assignedConversations,
        authoredMessages,
        ticketHistory,
        createdTickets,
        ticketComments,
        requestedApprovals,
        ticketAttachments,
        createdCampaigns,
        otherMemberships,
        routingReferences,
        deletesGlobalUser: otherMemberships === 0 && membership.user.platformRole === "USER",
      }),
      title: "Excluir atendente?",
      prompt: `Deseja realmente excluir o atendente "${name}"?`,
      record: {
        name,
        identifiers: [
          { label: "E-mail", value: membership.user.email },
          { label: "Perfil", value: membership.role.name },
        ],
      },
      dependencies,
      consequences: [
        {
          id: "attendant-account",
          text:
            otherMemberships === 0 && membership.user.platformRole === "USER"
              ? "O atendente e sua conta de acesso serão excluídos permanentemente; o e-mail poderá ser cadastrado novamente."
              : "O vínculo com esta empresa será removido, mas a conta será preservada porque possui outro vínculo ou acesso à plataforma.",
          irreversible: true,
        },
        {
          id: "preserve-operational-history",
          text: "Conversas, mensagens e históricos serão preservados.",
          irreversible: false,
        },
      ],
      confirmation: { level: "standard", confirmLabel: "Excluir" },
      blockedReason,
    };
  }

  private publishAuthorizationChanged(membershipId: string, reason: string) {
    this.realtime?.publish({ membershipId }, "authorization.updated", {
      membershipId,
      reason,
    });
  }

  private async assertMembershipEditable(
    db: PrismaService | Prisma.TransactionClient,
    membership: { id: string; userId: string; role: { key: string } },
    current: AuthenticatedUser,
  ) {
    if (membership.role.key !== "tenant_admin") return;
    if (current.roleKey !== "tenant_admin")
      throw new ForbiddenException("Somente administradores podem editar outro administrador.");
  }

  private async assertMasterMembershipProtected(membership: { id: string; tenantId: string }) {
    const original = await readOriginalAdministratorMembershipId(this.prisma, membership.tenantId);
    if (original === membership.id)
      throw new BadRequestException("O administrador master não pode ser desativado.");
  }

  private async assertAdministratorEmailChange(
    db: Prisma.TransactionClient | PrismaService,
    membership: { role: { key: string }; user: { email: string } },
    dto: UpdateUserDto,
    current: AuthenticatedUser,
  ) {
    if (
      membership.role.key !== "tenant_admin" ||
      dto.email === undefined ||
      dto.email.toLowerCase().trim() === membership.user.email.toLowerCase().trim()
    )
      return;
    if (!(await isRegisteredRootTenant(db, current.tenantId)))
      throw new ForbiddenException(
        "O e-mail do administrador só pode ser alterado pela tenant raiz.",
      );
  }

  private async assertOriginalSelfCredentialChange(
    membership: {
      id: string;
      userId: string;
      role: { key: string };
      user: { email: string; avatarUrl?: string | null; passwordHash: string };
    },
    dto: UpdateUserDto,
    current: AuthenticatedUser,
  ) {
    if (
      membership.role.key !== "tenant_admin" ||
      membership.id !== current.membershipId ||
      membership.userId !== current.userId
    )
      return false;
    const changed =
      Boolean(dto.password) ||
      (dto.email !== undefined && dto.email.toLowerCase().trim() !== membership.user.email) ||
      (dto.avatarUrl !== undefined &&
        normalizeAvatarUrl(dto.avatarUrl) !== (membership.user.avatarUrl ?? null));
    if (!changed) return false;
    // Attendant editing uses the authenticated, authorized original administrator session.
    // Keep the new-password reuse protection without requiring the old password in this form.
    if (dto.password && (await compare(dto.password, membership.user.passwordHash))) {
      throw new BadRequestException("A nova senha deve ser diferente da senha atual.");
    }
    return true;
  }

  private assertPlatformIdentityProtected(
    membership: { user: { platformRole: string } },
    dto: Pick<UpdateUserDto, "email" | "password" | "status" | "avatarUrl">,
  ) {
    if (
      membership.user.platformRole !== "USER" &&
      [dto.email, dto.password, dto.status, dto.avatarUrl].some((value) => value !== undefined)
    ) {
      throw new ForbiddenException(
        "Credenciais e dados globais de uma conta da plataforma não podem ser alterados pela gestão de atendentes.",
      );
    }
  }

  private assertSelfAccessPreserved(
    membership: { id: string; userId: string; role: { id: string } },
    dto: Pick<UpdateUserDto, "status" | "membershipStatus" | "roleId">,
    current: AuthenticatedUser,
  ) {
    if (membership.id !== current.membershipId && membership.userId !== current.userId) return;
    const disablesUser = dto.status !== undefined && dto.status !== "ACTIVE";
    const disablesMembership =
      dto.membershipStatus !== undefined && dto.membershipStatus !== "ACTIVE";
    const changesRole = dto.roleId !== undefined && dto.roleId !== membership.role.id;
    if (disablesUser || disablesMembership || changesRole) {
      throw new ForbiddenException(
        "Você não pode bloquear seu próprio usuário nem alterar o próprio perfil de acesso.",
      );
    }
  }

  private async assertCentralAccountAuthority(
    db: PrismaService | Prisma.TransactionClient,
    roleId: string,
    dto: Pick<UpdateUserDto, "email" | "password" | "status" | "membershipStatus" | "roleId">,
    current: AuthenticatedUser,
  ) {
    if (
      ![dto.email, dto.password, dto.status, dto.membershipStatus, dto.roleId].some(
        (v) => v !== undefined,
      )
    )
      return;
    if (!(await isRegisteredRootTenant(db, current.tenantId))) return;
    const role = await db.role.findFirst({
      where: { id: roleId, tenantId: current.tenantId },
      include: { permissions: { select: { permissionId: true } } },
    });
    if (!role) throw new BadRequestException("Perfil inexistente para este tenant.");
    const central = effectiveCentralPermissions({ ...role, active: true }, true);
    if (central.some((p) => !(current.permissions as readonly string[] | undefined)?.includes(p)))
      throw new ForbiddenException(
        "Seu perfil não permite alterar o acesso ou as credenciais deste usuário da Central.",
      );
  }

  private async defaultRoleId(tenantId: string) {
    const role = await this.prisma.role.findUnique({
      where: { tenantId_key: { tenantId, key: "agent" } },
    });
    if (!role) throw new BadRequestException("Role padrão não encontrada.");
    return role.id;
  }

  private async assertRoleInTenant(
    roleId: string,
    tenantId: string,
    db: PrismaService | Prisma.TransactionClient = this.prisma,
  ) {
    const role = await db.role.findFirst({
      where: { id: roleId, tenantId },
      include: { permissions: { select: { permissionId: true } } },
    });
    if (!role) throw new BadRequestException("Role inexistente para este tenant.");
    return role;
  }

  private async assertAssignableRole(
    roleId: string,
    current: AuthenticatedUser,
    db: PrismaService | Prisma.TransactionClient = this.prisma,
    persistOriginal = false,
  ) {
    const role = await this.assertRoleInTenant(roleId, current.tenantId, db);
    if (role.active === false) {
      throw new BadRequestException("Perfil de Acesso inativo não pode ser atribuído.");
    }
    if (role.key === "tenant_admin") {
      if (persistOriginal) await claimOriginalTenantAdministrator(db, current);
      else await assertOriginalAdministratorActor(db, current);
    }
    const centralGrants = role.permissions.map((p) => p.permissionId).filter(isCentralPermission);
    if (
      centralGrants.some(
        (p) => !(current.permissions as readonly string[] | undefined)?.includes(p),
      )
    )
      throw new ForbiddenException("Você não pode atribuir um perfil da Central que não possui.");
    if (current.roleKey === "tenant_admin") return;
    const granted = new Set<string>(current.permissions ?? []);
    const requiredPermissions = [
      ...effectivePermissions(role),
      ...role.permissions.map((p) => p.permissionId).filter(isCentralPermission),
    ];
    const forbiddenPermission = requiredPermissions.find((permission) => !granted.has(permission));
    if (forbiddenPermission) {
      throw new ForbiddenException("Você não pode atribuir um perfil com permissões superiores.");
    }
    const assignedConnectionIds = roleConnectionIds(role) ?? [];
    const allowedConnectionIds = new Set(current.connectionIds ?? []);
    if (assignedConnectionIds.some((id) => !allowedConnectionIds.has(id))) {
      throw new ForbiddenException("Você não pode atribuir um perfil com instâncias superiores.");
    }
    if (roleChatDepartmentIds(role) === null && current.chatDepartmentIds !== null)
      throw new ForbiddenException(
        "Você não pode atribuir um perfil com departamentos superiores.",
      );
    const assignedDepartmentIds = roleChatDepartmentIds(role) ?? [];
    const allowedDepartmentIds = new Set(current.chatDepartmentIds ?? []);
    if (
      current.chatDepartmentIds !== null &&
      assignedDepartmentIds.some((id) => !allowedDepartmentIds.has(id))
    ) {
      throw new ForbiddenException(
        "Você não pode atribuir um perfil com departamentos superiores.",
      );
    }
  }

  private async assertDepartmentsInTenant(departmentIds: string[], tenantId: string) {
    if (!departmentIds.length) return;
    const count = await this.prisma.department.count({
      where: { tenantId, id: { in: departmentIds }, active: true },
    });
    if (count !== new Set(departmentIds).size) {
      throw new BadRequestException("Departamento inexistente para este tenant.");
    }
  }

  private async assertNameAvailable(
    tx: Prisma.TransactionClient,
    tenantId: string,
    name: string,
    excludeMembershipId?: string,
  ) {
    const normalizedName = normalizeUserName(name);
    const memberships = await tx.tenantMembership.findMany({
      where: { tenantId, ...(excludeMembershipId ? { id: { not: excludeMembershipId } } : {}) },
      select: { presentationName: true, user: { select: { email: true } } },
    });
    if (
      memberships.some(
        (membership) =>
          normalizeUserName(membership.presentationName?.trim() || membership.user.email) ===
          normalizedName,
      )
    ) {
      throw new BadRequestException("Já existe um atendente com este nome.");
    }
  }

  private async findMembershipOrThrow(
    id: string,
    tenantId: string,
    db: Pick<PrismaService, "tenantMembership"> = this.prisma,
  ) {
    const membership = await db.tenantMembership.findFirst({
      where: { id, tenantId, role: { key: { not: "customer_portal" } } },
      include: { user: true, role: true, departments: { include: { department: true } } },
    });
    if (!membership || membership.role.key === "customer_portal") {
      throw new NotFoundException("Usuário não encontrado.");
    }
    return membership;
  }

  private async replaceDepartments(
    tx: Pick<PrismaService, "departmentMembership">,
    tenantId: string,
    membershipId: string,
    departmentIds: string[],
  ) {
    await tx.departmentMembership.deleteMany({ where: { tenantId, membershipId } });
    if (!departmentIds.length) return;
    await tx.departmentMembership.createMany({
      data: [...new Set(departmentIds)].map((departmentId) => ({
        tenantId,
        membershipId,
        departmentId,
      })),
      skipDuplicates: true,
    });
  }

  private serializeMembership(membership: MembershipWithRelations) {
    return {
      id: membership.id,
      status: membership.status,
      createdAt: membership.createdAt,
      updatedAt: membership.updatedAt,
      presentationName: membership.presentationName,
      lastAccessAt: membership.lastAccessAt ?? null,
      user: {
        id: membership.user.id,
        email: membership.user.email,
        // A listagem de atendentes deve sempre exibir o nome configurado para o administrador.
        // O nome persistido no usuário continua intacto e é usado apenas para regras internas.
        name: membership.presentationName?.trim() || membership.user.email,
        presentationName: membership.presentationName,
        avatarUrl: membership.user.avatarUrl,
        keepSidebarCollapsed: membership.user.keepSidebarCollapsed,
        chatBubbleColor: membership.user.chatBubbleColor,
        chatBubbleTextColor: membership.user.chatBubbleTextColor,
        customerBubbleColor: membership.user.customerBubbleColor,
        customerBubbleTextColor: membership.user.customerBubbleTextColor,
        chatBackgroundColor: membership.user.chatBackgroundColor,
        chatBackgroundMode: membership.user.chatBackgroundMode,
        status: membership.user.status,
        platformRole: membership.user.platformRole,
      },
      role: {
        id: membership.role.id,
        key: membership.role.key,
        name: membership.role.name,
      },
      departments: membership.departments.map((item) => this.serializeDepartment(item.department)),
    };
  }

  private serializeDepartment(department: {
    id: string;
    name: string;
    description: string | null;
    color: string;
    active: boolean;
  }) {
    return {
      id: department.id,
      name: department.name,
      description: department.description,
      color: department.color,
      active: department.active,
    };
  }
}

function hashToken(token: string) {
  return createHash("sha256").update(token.trim(), "utf8").digest("hex");
}

function exposeLocalTokens() {
  return process.env.NODE_ENV !== "production" || process.env.TRIXUS_EXPOSE_LOCAL_TOKENS === "true";
}

function tenantAppUrl() {
  return (
    process.env.TRIXUS_TENANT_APP_URL ??
    process.env.TRIXUS_PUBLIC_APP_URL ??
    "http://localhost:5173"
  ).replace(/\/$/, "");
}

function normalizeAvatarUrl(value: string | null | undefined) {
  if (value === undefined) return undefined;
  if (value === null || value.trim() === "") return null;
  const trimmed = value.trim();
  if (!/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(trimmed)) {
    throw new BadRequestException("Imagem de perfil invalida.");
  }
  return trimmed;
}

function normalizeChatColor(value: string | null | undefined) {
  if (value === undefined) return undefined;
  if (value === null || value.trim() === "") return null;
  return value.trim().toUpperCase();
}

function normalizeUserName(value: string) {
  return value
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("pt-BR");
}

function assertBcryptPasswordLength(value: string) {
  if (Buffer.byteLength(value, "utf8") > 72) {
    throw new BadRequestException("A senha deve possuir no máximo 72 bytes.");
  }
}
