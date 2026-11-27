import { removeDisabledModulePermissions } from "../auth/provisioning/module-permissions.participant";
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import type { UpdateTenantDto, UpdateTenantConfigurationDto } from "../platform/platform.dto";
import { PlatformAuditService } from "../platform/platform-audit.service";
import { PlanEntitlementService, coerceLimitOverrides } from "../platform/plan-entitlement.service";
const CAMPAIGN_MODULE_PERMISSION_IDS = [
  "campaigns.read",
  "campaigns.create",
  "campaigns.update",
  "campaigns.delete",
] as const;
const TICKET_MODULE_PERMISSION_IDS = [
  "tickets.read",
  "tickets.create",
  "tickets.update",
  "tickets.delete",
  "chat.tickets.create",
] as const;
@Injectable()
export class ControlTenantConfigurationService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(PlatformAuditService) private readonly audit: PlatformAuditService,
    @Inject(PlanEntitlementService) private readonly entitlements: PlanEntitlementService,
  ) {}
  async updateTenant(id: string, dto: UpdateTenantDto, current: AuthenticatedUser) {
    await this.requireTenant(id);
    const tenant = await this.prisma.tenant.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        legalName: nullable(dto.legalName),
        displayName: nullable(dto.displayName),
        billingEmail: normalizeNullableEmail(dto.billingEmail),
        technicalEmail: normalizeNullableEmail(dto.technicalEmail),
        responsibleName: nullable(dto.responsibleName),
        responsibleEmail: normalizeNullableEmail(dto.responsibleEmail),
        responsiblePhone: nullable(dto.responsiblePhone),
        responsibleTitle: nullable(dto.responsibleTitle),
        notes: nullable(dto.notes),
        maxUsers: dto.maxUsers,
        maxConnections: dto.maxConnections,
      },
    });
    await this.audit.record({
      actor: current,
      action: "tenant.updated",
      targetType: "tenant",
      targetId: id,
      tenantId: id,
    });
    return tenant;
  }
  async tenantConfiguration(id: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id },
      select: {
        id: true,
        maxUsers: true,
        maxConnections: true,
        featureOverrides: true,
        limitOverrides: true,
      },
    });
    if (!tenant) throw new NotFoundException("Tenant não encontrado.");
    const effective = await this.entitlements.getEntitlements(id);
    const featureOverrides = jsonRecord(tenant.featureOverrides);
    return {
      tenantId: id,
      modules: {
        chat: effective.features.chat,
        campaigns: effective.features.campaigns,
        tickets: effective.features.tickets,
        telemetry: effective.features.telemetry === true,
      },
      lockedModules: [],
      limits: effective.limits,
      overrides: {
        modules: {
          ...(typeof featureOverrides.chat === "boolean" ? { chat: featureOverrides.chat } : {}),
          ...(typeof featureOverrides.campaigns === "boolean"
            ? { campaigns: featureOverrides.campaigns }
            : {}),
          ...(typeof featureOverrides.tickets === "boolean"
            ? { tickets: featureOverrides.tickets }
            : {}),
        },
        limits: {
          ...coerceLimitOverrides(tenant.limitOverrides),
          ...(tenant.maxUsers == null ? {} : { maxUsers: tenant.maxUsers }),
          ...(tenant.maxConnections == null ? {} : { maxConnections: tenant.maxConnections }),
        },
      },
    };
  }
  async updateTenantConfiguration(
    id: string,
    dto: UpdateTenantConfigurationDto,
    current: AuthenticatedUser,
  ) {
    const disabledPermissionIds = [
      // Legacy campaigns flags must not remove grants from a screen belonging to Chat.
      ...(dto.modules?.tickets === false ? TICKET_MODULE_PERMISSION_IDS : []),
    ];
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`SELECT id FROM "tenants" WHERE id = ${id} FOR UPDATE`);
      const existing = await tx.tenant.findUnique({
        where: { id },
        select: {
          id: true,
          featureOverrides: true,
          limitOverrides: true,
          maxUsers: true,
          maxConnections: true,
        },
      });
      if (!existing) throw new NotFoundException("Tenant não encontrado.");

      const featureOverrides = jsonRecord(existing.featureOverrides);
      if (dto.modules?.telemetry !== undefined) featureOverrides.telemetry = dto.modules.telemetry;
      if (dto.modules?.chat !== undefined) featureOverrides.chat = dto.modules.chat;
      if (dto.modules?.campaigns !== undefined) {
        featureOverrides.campaigns = dto.modules.campaigns;
      }
      if (dto.modules?.tickets !== undefined) featureOverrides.tickets = dto.modules.tickets;

      const limitOverrides = jsonRecord(existing.limitOverrides);
      let maxUsers = existing.maxUsers;
      let maxConnections = existing.maxConnections;
      for (const [key, value] of Object.entries(dto.limits ?? {})) {
        if (key === "maxUsers") {
          maxUsers = value == null ? null : Number(value);
        } else if (key === "maxConnections") {
          maxConnections = value == null ? null : Number(value);
        } else if (value == null) {
          delete limitOverrides[key];
        } else {
          limitOverrides[key] = Number(value);
        }
      }

      await tx.tenant.update({
        where: { id },
        data: {
          featureOverrides: featureOverrides as Prisma.InputJsonObject,
          limitOverrides: limitOverrides as Prisma.InputJsonObject,
          maxUsers,
          maxConnections,
        },
      });
      if (disabledPermissionIds.length > 0) {
        await removeDisabledModulePermissions(tx, id, disabledPermissionIds);
      }
    });
    await this.audit.record({
      actor: current,
      action: "tenant.configuration.updated",
      targetType: "tenant",
      targetId: id,
      tenantId: id,
      metadata: {
        modules: dto.modules ?? {},
        limits: dto.limits ?? {},
      },
    });
    return this.tenantConfiguration(id);
  }
  private async requireTenant(id: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id } });
    if (!tenant) throw new NotFoundException("Tenant não encontrado.");
    return tenant;
  }
}
function nullable(value?: string | null) {
  if (value === undefined) return undefined;
  return value?.trim() || null;
}
function normalizeNullableEmail(value?: string | null) {
  if (value === undefined) return undefined;
  return value?.trim().toLocaleLowerCase("en-US") || null;
}
function jsonRecord(value: unknown): Record<string, boolean | number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: Record<string, boolean | number> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "boolean" || (typeof item === "number" && Number.isFinite(item))) {
      result[key] = item;
    }
  }
  return result;
}
