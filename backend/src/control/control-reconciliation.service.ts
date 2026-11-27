import { createHash } from "node:crypto";
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import { moduleAwarePermissions } from "../auth/effective-permissions";
import {
  coerceFeatures,
  coerceLimits,
  coerceLimitOverrides,
  mergeFeatureOverrides,
} from "../platform/plan-entitlement.service";
import { readProductLicenses } from "../platform/product-license";
import { controlRootTenantId, ROOT_TENANT_REGISTRY_KEY } from "./control-root";
import { buildLegacyControlPolicy } from "./legacy-control-policy";
import {
  CONTROL_FEATURE_KEYS,
  CONTROL_LIMIT_KEYS,
  CONTROL_POLICY_PREFIX,
  CONTROL_MIGRATION_PREFIX,
  readControlPolicy,
  resolveControlAvailability,
  type ControlPolicy,
  type ResolvedControlPolicy,
} from "./control-policy";

const MAX_CONTEXTS = 500;
const MAX_ALLOCATIONS = 5000;
const fingerprint = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
type Issue = { code: string; severity: "warning" | "blocking"; productId?: string };
const canonicalFeatures = (value: ReturnType<typeof coerceFeatures>) =>
  Object.fromEntries(CONTROL_FEATURE_KEYS.map((key) => [key, value[key] === true]));
function compositionOverScope(value: unknown) {
  if (!Array.isArray(value)) return false;
  if (value.length > MAX_ALLOCATIONS) return true;
  let items = 0;
  for (const entry of value) {
    if (entry && typeof entry === "object" && Array.isArray((entry as { items?: unknown }).items)) {
      items += (entry as { items: unknown[] }).items.length;
      if (items > MAX_ALLOCATIONS) return true;
    }
  }
  return false;
}
const roleSelect = {
  id: true,
  key: true,
  active: true,
  metadata: true,
  permissions: { select: { permissionId: true }, orderBy: { permissionId: "asc" } },
} as const;

@Injectable()
export class ControlReconciliationService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** No row/advisory locks, audit writes or import. Every read sees the same DB snapshot. */
  async preview(tenantId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        return this.previewInTransaction(tx, tenantId);
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        maxWait: 5000,
        timeout: 15000,
      },
    );
  }
  /** Local participant only; caller owns isolation/locks. Never exposed as authenticated RPC. */
  async previewInTransaction(tx: Prisma.TransactionClient, tenantId: string) {
    const [clock] = await tx.$queryRaw<
      Array<{ observedAt: Date }>
    >`SELECT transaction_timestamp() AS "observedAt"`;
    const tenant = await tx.tenant.findUnique({
      where: { id: tenantId },
      select: {
        id: true,
        status: true,
        maxUsers: true,
        maxConnections: true,
        featureOverrides: true,
        limitOverrides: true,
      },
    });
    if (!tenant) throw new NotFoundException("Tenant não encontrada.");
    const [
      sources,
      settings,
      memberships,
      portals,
      portalRole,
      seats,
      connectionLinks,
      connections,
    ] = await Promise.all([
      tx.tenantSubscription.findMany({
        where: { tenantId, status: { in: ["TRIALING", "ACTIVE", "PAST_DUE", "SUSPENDED"] } },
        orderBy: { createdAt: "desc" },
        take: 2,
        select: {
          id: true,
          planId: true,
          status: true,
          createdAt: true,
          revision: true,
          featuresSnapshot: true,
          limitsSnapshot: true,
          compositionSnapshot: true,
          plan: { select: { code: true } },
        },
      }),
      tx.platformSetting.findMany({
        where: {
          key: {
            in: [
              CONTROL_POLICY_PREFIX + tenantId,
              CONTROL_MIGRATION_PREFIX + tenantId,
              ROOT_TENANT_REGISTRY_KEY,
            ],
          },
        },
        select: { key: true, value: true },
        orderBy: { key: "asc" },
      }),
      tx.tenantMembership.findMany({
        where: { tenantId },
        orderBy: { id: "asc" },
        take: MAX_CONTEXTS + 1,
        select: {
          id: true,
          status: true,
          user: { select: { status: true } },
          role: { select: roleSelect },
        },
      }),
      tx.customerPortalAccess.findMany({
        where: {
          tenantId,
          active: true,
          contact: { active: true, archivedAt: null },
          customer: { status: "ACTIVE", archivedAt: null },
          branch: { status: "ACTIVE", archivedAt: null },
          membership: { status: "ACTIVE", user: { status: "ACTIVE" } },
          OR: [
            { accessProfile: "FULL_ACCESS" },
            { department: { active: true, archivedAt: null } },
          ],
        },
        orderBy: { id: "asc" },
        take: MAX_CONTEXTS + 1,
        select: { id: true, membershipId: true },
      }),
      tx.role.findUnique({
        where: { tenantId_key: { tenantId, key: "customer_portal" } },
        select: roleSelect,
      }),
      tx.productMembershipAccess.findMany({
        where: { tenantId, active: true },
        orderBy: [{ productId: "asc" }, { membershipId: "asc" }],
        take: MAX_ALLOCATIONS + 1,
        select: {
          productId: true,
          membershipId: true,
          membership: { select: { status: true, user: { select: { status: true } } } },
        },
      }),
      tx.productConnectionAccess.findMany({
        where: { tenantId, active: true },
        orderBy: [{ productId: "asc" }, { connectionId: "asc" }],
        take: MAX_ALLOCATIONS + 1,
        select: {
          productId: true,
          connectionId: true,
          connection: { select: { tenantId: true, status: true, archivedAt: true } },
        },
      }),
      tx.messagingConnection.findMany({
        where: { tenantId },
        orderBy: { id: "asc" },
        take: MAX_CONTEXTS + 1,
        select: { id: true, status: true, archivedAt: true },
      }),
    ]);
    const source = sources[0] ?? null;
    const issues: Issue[] = [];
    const reportBase = {
      tenantId,
      observedAt: clock.observedAt.toISOString(),
      readOnly: true,
      migrationAuthorized: false,
      tenantStatus: tenant.status,
      tenantOperational: ["ACTIVE", "TRIAL"].includes(tenant.status),
      scope: {
        globalUsageChecked: false,
        sessionAdmissionChecked: false,
        payloadBytesBounded: false,
        instanceDepartmentScopeChecked: false,
        caps: { contexts: MAX_CONTEXTS, allocations: MAX_ALLOCATIONS },
      },
    };
    if (
      [memberships.length, portals.length, connections.length].some((n) => n > MAX_CONTEXTS) ||
      [seats.length, connectionLinks.length].some((n) => n > MAX_ALLOCATIONS)
    )
      return {
        ...reportBase,
        assessment: "blocked",
        complete: false,
        issues: [{ code: "REPORT_SCOPE_LIMIT", severity: "blocking" }],
      };
    if (sources.length > 1 && sources[0].createdAt.getTime() === sources[1].createdAt.getTime())
      issues.push({ code: "AMBIGUOUS_LATEST_LEGACY_SOURCE", severity: "blocking" });
    let root: boolean;
    let effectiveRootId: string | null;
    let current: ResolvedControlPolicy | null;
    try {
      effectiveRootId = controlRootTenantId(settings);
      root = effectiveRootId === tenantId;
      current = await readControlPolicy(
        { platformSetting: { findMany: async () => settings } },
        tenantId,
      );
    } catch {
      return {
        ...reportBase,
        complete: false,
        assessment: "blocked",
        issues: [{ code: "INVALID_CONTROL_AUTHORITY_OR_ROOT", severity: "blocking" }],
      };
    }
    if (
      compositionOverScope(source?.compositionSnapshot) ||
      compositionOverScope(current?.sourcePolicy?.composition ?? current?.composition)
    )
      return {
        ...reportBase,
        root,
        alreadyMigrated: current !== null,
        assessment: "blocked",
        complete: false,
        issues: [{ code: "REPORT_SCOPE_LIMIT", severity: "blocking" }],
      };
    if (!source)
      return {
        ...reportBase,
        root,
        alreadyMigrated: current !== null,
        complete: false,
        assessment: current ? "not_applicable" : "blocked",
        issues: [
          {
            code: current ? "CONTROL_NATIVE_WITHOUT_LEGACY_SOURCE" : "LEGACY_SOURCE_NOT_FOUND",
            severity: current ? "warning" : "blocking",
          },
        ],
      };
    let candidate: ControlPolicy;
    try {
      candidate = buildLegacyControlPolicy(tenantId, source);
    } catch {
      return {
        ...reportBase,
        root,
        alreadyMigrated: current !== null,
        complete: false,
        assessment: "blocked",
        issues: [{ code: "LEGACY_IMPORT_NOT_REPRESENTABLE", severity: "blocking" }],
      };
    }
    const projected = current ?? resolveControlAvailability(candidate, root);
    const nextRows = current
      ? settings
      : [
          ...settings.filter((row) => row.key === ROOT_TENANT_REGISTRY_KEY),
          { key: CONTROL_POLICY_PREFIX + tenantId, value: candidate },
          {
            key: CONTROL_MIGRATION_PREFIX + tenantId,
            value: { tenantId, revision: candidate.revision },
          },
        ];
    const assignments = new Map<string, Array<{ productId: string }>>();
    const usersUsed = new Map<string, number>();
    for (const link of seats) {
      assignments.set(link.membershipId, [
        ...(assignments.get(link.membershipId) ?? []),
        { productId: link.productId },
      ]);
      if (link.membership.status === "ACTIVE" && link.membership.user.status === "ACTIVE")
        usersUsed.set(link.productId, (usersUsed.get(link.productId) ?? 0) + 1);
    }
    const reader = (rows: Array<{ key: string; value: unknown }>, expectedMembership: string) => ({
      platformSetting: { findMany: async () => rows },
      tenantSubscription: { findFirst: async () => source },
      productMembershipAccess: {
        findMany: async () => assignments.get(expectedMembership) ?? [],
        count: async (args: unknown) =>
          usersUsed.get((args as { where: { productId: string } }).where.productId) ?? 0,
      },
    });
    const beforeFeatures = canonicalFeatures(
      mergeFeatureOverrides(coerceFeatures(source.featuresSnapshot), tenant.featureOverrides),
    );
    const afterFeatures = canonicalFeatures(
      projected.rootAvailability
        ? projected.features
        : mergeFeatureOverrides(projected.features, tenant.featureOverrides),
    );
    const limits = (base: ReturnType<typeof coerceLimits>) => ({
      ...base,
      ...(tenant.maxUsers != null ? { maxUsers: tenant.maxUsers } : {}),
      ...(tenant.maxConnections != null ? { maxConnections: tenant.maxConnections } : {}),
      ...coerceLimitOverrides(tenant.limitOverrides),
    });
    const beforeLimits = limits(coerceLimits(source.limitsSnapshot)),
      afterLimits = limits(projected.limits);
    const baseBefore = canonicalFeatures(coerceFeatures(source.featuresSnapshot));
    const baseAfter = canonicalFeatures((projected.sourcePolicy ?? projected).features);
    const featureDiffs = CONTROL_FEATURE_KEYS.filter(
      (key) => beforeFeatures[key] !== afterFeatures[key],
    ).map((key) => ({
      key,
      before: beforeFeatures[key],
      after: afterFeatures[key],
      classification: root ? "expected_root_difference" : "unexpected_difference",
    }));
    const baseFeatureDiffs = CONTROL_FEATURE_KEYS.filter(
      (key) => baseBefore[key] !== baseAfter[key],
    ).map((key) => ({
      key,
      before: baseBefore[key],
      after: baseAfter[key],
      classification: "base_difference_requires_review",
    }));
    const limitDiffs = CONTROL_LIMIT_KEYS.filter(
      (key) => beforeLimits[key] !== afterLimits[key],
    ).map((key) => ({ key, before: beforeLimits[key], after: afterLimits[key] }));
    const permissionDiffs: Array<{
      context: string;
      id: string;
      membershipId: string;
      roleId: string;
      added: string[];
      removed: string[];
      scopeFingerprint: string;
    }> = [];
    let evaluatedContexts = 0;
    const compare = async (
      context: string,
      id: string,
      membershipId: string,
      role: NonNullable<typeof portalRole>,
      active: boolean,
    ) => {
      evaluatedContexts += 1;
      const before = active
        ? await moduleAwarePermissions(
            reader([], membershipId),
            tenantId,
            tenant.featureOverrides,
            role,
            membershipId,
          )
        : [];
      const after = active
        ? await moduleAwarePermissions(
            reader(nextRows, membershipId),
            tenantId,
            tenant.featureOverrides,
            role,
            membershipId,
          )
        : [];
      const added = after.filter((p) => !before.includes(p)),
        removed = before.filter((p) => !after.includes(p));
      if (added.length || removed.length)
        permissionDiffs.push({
          context,
          id,
          membershipId,
          roleId: role.id,
          added,
          removed,
          scopeFingerprint: fingerprint(role.metadata),
        });
    };
    for (const member of memberships)
      await compare(
        member.role.key === "customer_portal" ? "legacy_portal_membership" : "internal_membership",
        member.id,
        member.id,
        member.role,
        reportBase.tenantOperational &&
          member.status === "ACTIVE" &&
          member.user.status === "ACTIVE",
      );
    for (const access of portals) {
      if (portalRole?.active && access.membershipId)
        await compare(
          "customer_portal_access",
          access.id,
          access.membershipId,
          portalRole,
          reportBase.tenantOperational,
        );
      else issues.push({ code: "PORTAL_ROLE_OR_MEMBERSHIP_UNAVAILABLE", severity: "warning" });
    }
    const oldLicenses = readProductLicenses(source.compositionSnapshot),
      newLicenses = readProductLicenses(projected.composition);
    const technicalComposition = (licenses: typeof oldLicenses) => ({
      legacy: licenses.legacy,
      products: licenses.products
        .map((p) => ({
          productId: p.productId,
          moduleKey: p.moduleKey,
          tenantLicense: p.tenantLicense,
          users: p.users,
          connections: p.connections,
        }))
        .sort((a, b) => a.productId.localeCompare(b.productId)),
    });
    const compositionBefore = technicalComposition(oldLicenses),
      compositionAfter = technicalComposition(newLicenses);
    const compositionChanged = fingerprint(compositionBefore) !== fingerprint(compositionAfter);
    const storedTargetComposition = (projected.sourcePolicy ?? projected).composition;
    if (
      Array.isArray(storedTargetComposition) &&
      readProductLicenses(storedTargetComposition).products.length !==
        storedTargetComposition.length
    )
      issues.push({
        code: "PERSISTED_CONTROL_COMPOSITION_INVALID_ENTRIES",
        severity: "warning",
      });
    if (
      !oldLicenses.legacy &&
      (!Array.isArray(source.compositionSnapshot) ||
        oldLicenses.products.length !== source.compositionSnapshot.length)
    )
      issues.push({ code: "LEGACY_COMPOSITION_INVALID_ENTRIES", severity: "warning" });
    const productIds = new Set(
      [...oldLicenses.products, ...newLicenses.products].map((p) => p.productId),
    );
    const catalogue = productIds.size
      ? await tx.catalogProduct.findMany({
          where: { id: { in: [...productIds] } },
          select: { id: true, moduleKey: true, status: true, archivedAt: true },
          orderBy: { id: "asc" },
        })
      : [];
    const connectionsUsed = new Map<string, number>();
    for (const link of connectionLinks) {
      if (link.connection.tenantId !== tenantId)
        issues.push({
          code: "FOREIGN_CONNECTION_ALLOCATION",
          severity: "blocking",
          productId: link.productId,
        });
      if (!link.connection.archivedAt && link.connection.status !== "REMOVED")
        connectionsUsed.set(link.productId, (connectionsUsed.get(link.productId) ?? 0) + 1);
    }
    const products = oldLicenses.products.map((p) => {
      if (!catalogue.some((item) => item.id === p.productId && item.moduleKey === p.moduleKey))
        issues.push({
          code: "CATALOGUE_SNAPSHOT_MISMATCH",
          severity: "warning",
          productId: p.productId,
        });
      const catalogItem = catalogue.find((item) => item.id === p.productId);
      if (catalogItem && (catalogItem.status !== "ACTIVE" || catalogItem.archivedAt))
        issues.push({
          code: "CATALOGUE_PRODUCT_NOT_ACTIVE",
          severity: "warning",
          productId: p.productId,
        });
      const usedUsers = usersUsed.get(p.productId) ?? 0,
        usedConnections = connectionsUsed.get(p.productId) ?? 0;
      if ((!p.tenantLicense && usedUsers > p.users) || usedConnections > p.connections)
        issues.push({
          code: "LEGACY_ALLOCATION_ABOVE_SNAPSHOT",
          severity: "warning",
          productId: p.productId,
        });
      return {
        productId: p.productId,
        moduleKey: p.moduleKey,
        tenantLicense: p.tenantLicense,
        users: p.users,
        connections: p.connections,
        usedUsers,
        usedConnections,
      };
    });
    for (const product of newLicenses.products) {
      if (
        (!product.tenantLicense && (usersUsed.get(product.productId) ?? 0) > product.users) ||
        (connectionsUsed.get(product.productId) ?? 0) > product.connections
      )
        issues.push({
          code: "CONTROL_ALLOCATION_ABOVE_SNAPSHOT",
          severity: "warning",
          productId: product.productId,
        });
      if (
        !catalogue.some(
          (item) => item.id === product.productId && item.moduleKey === product.moduleKey,
        )
      )
        issues.push({
          code: "CONTROL_CATALOGUE_SNAPSHOT_MISMATCH",
          severity: "warning",
          productId: product.productId,
        });
    }
    for (const productId of [...new Set([...seats, ...connectionLinks].map((a) => a.productId))])
      if (!productIds.has(productId))
        issues.push({
          code: "ALLOCATION_NOT_IN_FROZEN_COMPOSITION",
          severity: "warning",
          productId,
        });
    const technicalAllows = (
      licenses: typeof oldLicenses,
      connectionId: string,
      module: "chat" | "campaigns",
    ) => {
      if (licenses.legacy) return true;
      return licenses.products.some(
        (p) =>
          p.moduleKey === module &&
          p.connections > 0 &&
          connectionLinks.some(
            (link) =>
              link.connectionId === connectionId &&
              link.productId === p.productId &&
              link.connection.tenantId === tenantId &&
              !link.connection.archivedAt &&
              link.connection.status !== "REMOVED",
          ) &&
          (connectionsUsed.get(p.productId) ?? 0) <= p.connections,
      );
    };
    const connectionDiffs = connections
      .filter((c) => !c.archivedAt && c.status !== "REMOVED")
      .flatMap((c) =>
        (["chat", "campaigns"] as const).flatMap((module) => {
          const before =
              beforeFeatures.chat &&
              beforeFeatures[module] &&
              technicalAllows(oldLicenses, c.id, module),
            after =
              afterFeatures.chat &&
              afterFeatures[module] &&
              technicalAllows(newLicenses, c.id, module);
          return before === after
            ? []
            : [
                {
                  connectionId: c.id,
                  module,
                  before,
                  after,
                  classification: root ? "expected_root_difference" : "unexpected_difference",
                },
              ];
        }),
      );
    const normalization = CONTROL_LIMIT_KEYS.filter((key) => {
      const raw = source.limitsSnapshot as Record<string, unknown> | null;
      return (
        !raw ||
        typeof raw[key] !== "number" ||
        raw[key] !== coerceLimits(source.limitsSnapshot)[key]
      );
    });
    if (normalization.length)
      issues.push({ code: "LEGACY_LIMIT_NORMALIZATION_USED", severity: "warning" });
    const unexpected =
      limitDiffs.length > 0 ||
      (!root && compositionChanged) ||
      (!root &&
        (featureDiffs.length > 0 || permissionDiffs.length > 0 || connectionDiffs.length > 0)) ||
      baseFeatureDiffs.length > 0;
    return {
      ...reportBase,
      complete: true,
      root,
      alreadyMigrated: current !== null,
      rootResolution: {
        tenantId: effectiveRootId,
        source: process.env.TRIXUS_ROOT_TENANT_ID?.trim()
          ? "environment"
          : settings.some((row) => row.key === ROOT_TENANT_REGISTRY_KEY)
            ? "registry"
            : "unconfigured",
      },
      assessment: issues.some((i) => i.severity === "blocking")
        ? "blocked"
        : unexpected || issues.length
          ? "review_required"
          : root &&
              (featureDiffs.length ||
                permissionDiffs.length ||
                connectionDiffs.length ||
                compositionChanged)
            ? "expected_root_difference"
            : "parity_observed",
      source: {
        subscriptionId: source.id,
        revision: source.revision,
        createdAt: source.createdAt.toISOString(),
        fingerprint: fingerprint(source),
        tiedLatest: issues.some((i) => i.code === "AMBIGUOUS_LATEST_LEGACY_SOURCE"),
      },
      target: {
        kind: current ? "persisted_control" : "exact_import_preview",
        revision: projected.revision,
        mode: projected.mode,
        persistedMode: (projected.sourcePolicy ?? projected).mode,
        policyFingerprint: fingerprint(projected.sourcePolicy ?? projected),
        compositionFingerprint: fingerprint(projected.composition),
      },
      features: {
        before: beforeFeatures,
        after: afterFeatures,
        differences: featureDiffs,
        baseDifferences: baseFeatureDiffs,
      },
      limits: {
        before: beforeLimits,
        after: afterLimits,
        differences: limitDiffs,
        normalizedLegacyKeys: normalization,
      },
      permissions: {
        contextsCompared: evaluatedContexts,
        portalContextsUnavailable: portals.length - (evaluatedContexts - memberships.length),
        differences: permissionDiffs,
        metadataPreserved: true,
      },
      allocations: {
        technicalCompositionChanged: compositionChanged,
        technicalComposition: {
          before: compositionBefore,
          after: compositionAfter,
          classification: compositionChanged
            ? root
              ? "expected_root_difference"
              : "unexpected_difference"
            : "equal",
        },
        beforeLegacy: oldLicenses.legacy,
        afterLegacy: newLicenses.legacy,
        products,
        connectionLicenseDifferences: connectionDiffs,
      },
      snapshotFingerprint: fingerprint({
        tenant,
        sources,
        settings,
        memberships,
        portals,
        portalRole,
        seats,
        connectionLinks,
        connections,
        catalogue,
        effectiveRootId,
      }),
      issues,
    };
  }
}
