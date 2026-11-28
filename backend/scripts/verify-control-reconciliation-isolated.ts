import "reflect-metadata";
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { PrismaClient, Prisma } from "../src/generated/prisma";
import { ControlReconciliationService } from "../src/control/control-reconciliation.service";
import { ControlEntitlementsService } from "../src/control/control-entitlements.service";
import {
  CONTROL_FEATURE_KEYS,
  CONTROL_LIMIT_KEYS,
  CONTROL_POLICY_PREFIX,
  CONTROL_MIGRATION_PREFIX,
} from "../src/control/control-policy";
import { PlanEntitlementService } from "../src/platform/plan-entitlement.service";
import { moduleAwarePermissions } from "../src/auth/effective-permissions";
import { assertProductConnectionUse } from "../src/platform/product-connection-license.service";
import { seedTenantRoles } from "../src/platform/tenant-role-seed";
import { startServiceApplication } from "../src/service-composition/http-application";
import { IdentityModule } from "../src/service-composition/identity.module";
import { ControlModule } from "../src/control/control.module";
import type { AuthenticatedUser } from "../src/auth/auth.types";

type Report = Awaited<ReturnType<ControlReconciliationService["preview"]>>;
function complete(report: Report) {
  assert.ok("features" in report && report.features);
  return report;
}
async function main() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  const db = new PrismaClient();
  const apps: Array<Awaited<ReturnType<typeof startServiceApplication>>> = [];
  let readonly: PrismaClient | undefined;
  const checks: string[] = [];
  try {
    const [target] = await db.$queryRaw<
      Array<{ marker: string | null }>
    >`SELECT current_setting('trixus.architecture_disposable', true) AS marker`;
    assert.equal(target.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    assert.match(target.marker ?? "", /^[0-9a-f]{48}$/);
    process.env.TRIXUS_ROOT_TENANT_ID = "";
    const suffix = randomUUID(),
      password = "Reconcile-Proof-Only-2026",
      passwordHash = await hash(password, 10);
    const actor = await db.user.create({
      data: {
        email: `reconcile-${suffix}@architecture.invalid`,
        name: "Synthetic actor",
        passwordHash,
        platformRole: "ADMIN",
      },
    });
    const user = await db.user.create({
      data: {
        email: `member-${suffix}@architecture.invalid`,
        name: "Synthetic member",
        passwordHash,
      },
    });
    const current = {
      userId: actor.id,
      platformRole: "ADMIN",
      surface: "platform",
    } as AuthenticatedUser;
    const features = Object.fromEntries(
      CONTROL_FEATURE_KEYS.map((key) => [key, key !== "subscriptions"]),
    );
    const limits = Object.fromEntries(CONTROL_LIMIT_KEYS.map((key) => [key, 20]));
    const audit = new ControlReconciliationService(db as never),
      control = new ControlEntitlementsService(db as never);
    async function fixture(
      options: {
        features?: Record<string, boolean>;
        limits?: Record<string, number>;
        composition?: Prisma.InputJsonValue | null;
        overrides?: Record<string, boolean>;
        limitOverrides?: Record<string, number>;
      } = {},
    ) {
      const id = randomUUID();
      const tenant = await db.tenant.create({
        data: {
          name: "Synthetic reconciliation",
          slug: `reconcile-${id}`,
          featureOverrides: options.overrides ?? {},
          limitOverrides: options.limitOverrides ?? {},
        },
      });
      const roles = await seedTenantRoles(db as never, tenant.id);
      const member = await db.tenantMembership.create({
        data: { tenantId: tenant.id, userId: user.id, roleId: roles.tenant_admin.id },
      });
      const plan = await db.plan.create({
        data: {
          code: `RECON-${id}`,
          name: "Synthetic plan",
          features: options.features ?? features,
          limits: options.limits ?? limits,
        },
      });
      const sub = await db.tenantSubscription.create({
        data: {
          tenantId: tenant.id,
          planId: plan.id,
          currentPeriodEnd: new Date(Date.now() + 600_000),
          featuresSnapshot: options.features ?? features,
          limitsSnapshot: options.limits ?? limits,
          ...(options.composition != null ? { compositionSnapshot: options.composition } : {}),
        },
      });
      return { tenant, roles, member, plan, sub };
    }
    async function stateHash() {
      const [state] = await db.$queryRaw<Array<{ value: string }>>`SELECT concat(
        (SELECT coalesce(jsonb_agg(t ORDER BY key)::text,'[]') FROM platform_settings t),
        (SELECT coalesce(jsonb_agg(t ORDER BY id)::text,'[]') FROM platform_audit_logs t),
        (SELECT coalesce(jsonb_agg(t ORDER BY id)::text,'[]') FROM tenant_subscriptions t),
        (SELECT coalesce(jsonb_agg(t ORDER BY id)::text,'[]') FROM tenants t),
        (SELECT coalesce(jsonb_agg(t ORDER BY id)::text,'[]') FROM auth_sessions t)
      ) AS value`;
      return createHash("sha256").update(state.value).digest("hex");
    }
    const normal = await fixture({
      overrides: { campaigns: false },
      limitOverrides: { maxUsers: 0 },
    });
    const state = await stateHash();
    const before = complete(await audit.preview(normal.tenant.id));
    assert.equal(before.assessment, "parity_observed");
    assert.equal(before.limits.after.maxUsers, 0);
    assert.equal(before.migrationAuthorized, false);
    assert.equal(before.readOnly, true);
    assert.equal(await stateHash(), state);
    const repeated = complete(await audit.preview(normal.tenant.id));
    assert.equal(repeated.snapshotFingerprint, before.snapshotFingerprint);
    const subBefore = await db.tenantSubscription.findUniqueOrThrow({
      where: { id: normal.sub.id },
    });
    await control.importLegacy(normal.tenant.id, current);
    const after = complete(await audit.preview(normal.tenant.id));
    assert.equal(after.assessment, "parity_observed");
    assert.equal(after.alreadyMigrated, true);
    const actual = await new PlanEntitlementService(db as never).getEntitlements(normal.tenant.id);
    assert.deepEqual(after.limits.after, actual.limits);
    for (const key of CONTROL_FEATURE_KEYS)
      assert.equal(after.features.after[key], actual.features[key] === true);
    assert.deepEqual(
      await db.tenantSubscription.findUniqueOrThrow({ where: { id: normal.sub.id } }),
      subBefore,
    );
    await assert.rejects(control.importLegacy(normal.tenant.id, current));
    checks.push(
      "ordinary tenant, overrides/zero limits, stable fingerprint and exact before/after import parity; snapshots immutable and repeat import denied",
    );
    const changed = await fixture({ features: { ...features, subscriptions: true } });
    const difference = complete(await audit.preview(changed.tenant.id));
    assert.equal(difference.assessment, "review_required");
    assert.ok(
      difference.features.differences.some(
        (d) => d.key === "subscriptions" && d.before && !d.after,
      ),
    );
    assert.ok(
      difference.permissions.differences.some((d) =>
        d.removed.some((p) => p.startsWith("subscriptions.")),
      ),
    );
    const noChangeState = await stateHash();
    await audit.preview(changed.tenant.id);
    assert.equal(await stateHash(), noChangeState);
    await control.importLegacy(changed.tenant.id, current);
    assert.equal(
      (await new PlanEntitlementService(db as never).getEntitlements(changed.tenant.id)).features
        .subscriptions,
      false,
    );
    const masked = await fixture({
      features: { ...features, subscriptions: true },
      overrides: { subscriptions: true },
    });
    const maskedReport = complete(await audit.preview(masked.tenant.id));
    assert.equal(maskedReport.features.differences.length, 0);
    assert.ok(maskedReport.features.baseDifferences.some((d) => d.key === "subscriptions"));
    checks.push(
      "current forced subscriptions=false is diagnosed without correction, including base differences masked by a tenant override",
    );
    const empty = await fixture({ composition: [] });
    const denied = complete(await audit.preview(empty.tenant.id));
    assert.equal(denied.allocations.beforeLegacy, false);
    assert.equal(denied.allocations.afterLegacy, false);
    assert.equal(denied.assessment, "parity_observed");
    const malformed = await fixture({ composition: { invalid: true } });
    assert.equal((await audit.preview(malformed.tenant.id)).assessment, "blocked");
    const partial = await fixture({ composition: [{ invalid: true }] });
    assert.ok(
      (await audit.preview(partial.tenant.id)).issues.some(
        (i) => i.code === "LEGACY_COMPOSITION_INVALID_ENTRIES",
      ),
    );
    const fractional = await fixture({ limits: { ...limits, maxUsers: 1.5 } });
    assert.ok(
      (await audit.preview(fractional.tenant.id)).issues.some(
        (i) => i.code === "LEGACY_IMPORT_NOT_REPRESENTABLE",
      ),
    );
    checks.push(
      "null versus empty deny-all composition preserved; invalid composition and fractional limits are surfaced without repair",
    );
    const corrupt = await fixture();
    await db.platformSetting.create({
      data: {
        key: CONTROL_MIGRATION_PREFIX + corrupt.tenant.id,
        value: { tenantId: corrupt.tenant.id, revision: 1 },
      },
    });
    assert.ok(
      (await audit.preview(corrupt.tenant.id)).issues.some(
        (i) => i.code === "INVALID_CONTROL_AUTHORITY_OR_ROOT",
      ),
    );
    const tied = await fixture();
    await db.tenantSubscription.create({
      data: {
        tenantId: tied.tenant.id,
        planId: tied.plan.id,
        createdAt: tied.sub.createdAt,
        currentPeriodEnd: new Date(Date.now() + 600_000),
        featuresSnapshot: features,
        limitsSnapshot: limits,
      },
    });
    assert.equal((await audit.preview(tied.tenant.id)).assessment, "blocked");
    const native = await db.tenant.create({
      data: { name: "Native fixture", slug: `native-${suffix}` },
    });
    await control.save(
      native.id,
      { expectedRevision: 0, mode: "legacy", features, limits, reason: "Native isolated policy" },
      current,
    );
    assert.equal((await audit.preview(native.id)).assessment, "not_applicable");
    checks.push(
      "orphan authority fails closed; tied latest eligible source blocks comparison; native Control tenant is not misclassified as a legacy migration",
    );
    const root = await fixture({
      features: { ...features, chat: false },
      overrides: { tickets: false },
    });
    process.env.TRIXUS_ROOT_TENANT_ID = root.tenant.id;
    const rootReport = complete(await audit.preview(root.tenant.id));
    assert.equal(rootReport.assessment, "expected_root_difference");
    assert.ok(
      rootReport.features.differences.every((d) => d.classification === "expected_root_difference"),
    );
    await control.importLegacy(root.tenant.id, current);
    const rootActual = await new PlanEntitlementService(db as never).getEntitlements(
      root.tenant.id,
    );
    for (const key of CONTROL_FEATURE_KEYS)
      assert.equal(rootActual.features[key], rootReport.features.after[key]);
    process.env.TRIXUS_ROOT_TENANT_ID = "invalid";
    assert.equal((await audit.preview(root.tenant.id)).assessment, "blocked");
    process.env.TRIXUS_ROOT_TENANT_ID = "";
    checks.push(
      "root expansion is labeled expected and matches actual import; invalid protected root configuration blocks diagnosis",
    );
    const product = await db.catalogProduct.create({
      data: {
        name: `Synthetic technical product ${suffix}`,
        description: "Synthetic fixture",
        moduleKey: "tickets",
      },
    });
    await control.importLegacy(empty.tenant.id, current);
    await db.tenantMembership.update({
      where: { id: empty.member.id },
      data: { status: "DISABLED" },
    });
    await control.save(
      empty.tenant.id,
      {
        expectedRevision: 1,
        mode: "product_allocations",
        features,
        limits,
        composition: [
          {
            productId: product.id,
            moduleKey: "tickets",
            items: [{ kind: "TENANT_LICENSE", quantity: 1 }],
          },
        ],
        reason: "Synthetic future entitlement change",
      },
      current,
    );
    const changedComposition = complete(await audit.preview(empty.tenant.id));
    assert.equal(changedComposition.permissions.differences.length, 0);
    assert.equal(changedComposition.allocations.technicalCompositionChanged, true);
    assert.equal(changedComposition.assessment, "review_required");
    checks.push(
      "technical composition changes require review even with no active context to expose a permission difference",
    );
    const chatProduct = await db.catalogProduct.create({
      data: { name: "Synthetic Chat", description: "Synthetic fixture", moduleKey: "chat" },
    });
    const composed = await fixture({
      composition: [
        {
          productId: product.id,
          productName: "DO_NOT_SERIALIZE_PRIVATE_NOTE",
          moduleKey: "tickets",
          items: [
            { kind: "USERS", quantity: 1 },
            { kind: "CONNECTIONS", quantity: 0 },
          ],
        },
        {
          productId: chatProduct.id,
          moduleKey: "chat",
          items: [
            { kind: "TENANT_LICENSE", quantity: 1 },
            { kind: "CONNECTIONS", quantity: 1 },
          ],
        },
      ],
    });
    await db.productMembershipAccess.create({
      data: {
        tenantId: composed.tenant.id,
        productId: product.id,
        membershipId: composed.member.id,
        createdByUserId: actor.id,
      },
    });
    const connection = await db.messagingConnection.create({
      data: {
        tenantId: composed.tenant.id,
        name: "Synthetic connection",
        providerType: "EVOLUTION",
      },
    });
    const removed = await db.messagingConnection.create({
      data: {
        tenantId: composed.tenant.id,
        name: "Removed fixture",
        providerType: "EVOLUTION",
        status: "REMOVED",
      },
    });
    for (const connectionId of [connection.id, removed.id])
      await db.productConnectionAccess.create({
        data: {
          tenantId: composed.tenant.id,
          productId: chatProduct.id,
          connectionId,
          createdByUserId: actor.id,
        },
      });
    const seatReport = complete(await audit.preview(composed.tenant.id));
    assert.equal(seatReport.assessment, "parity_observed");
    assert.equal(
      seatReport.allocations.products.find((p) => p.productId === product.id)?.usedUsers,
      1,
    );
    assert.equal(
      seatReport.allocations.products.find((p) => p.productId === chatProduct.id)?.usedConnections,
      1,
    );
    assert.equal(seatReport.allocations.connectionLicenseDifferences.length, 0);
    await control.importLegacy(composed.tenant.id, current);
    const actualPermissions = await moduleAwarePermissions(
      db,
      composed.tenant.id,
      composed.tenant.featureOverrides,
      { key: "tenant_admin", permissions: [] },
      composed.member.id,
    );
    assert.ok(actualPermissions.includes("tickets.read"));
    await assertProductConnectionUse(db, composed.tenant.id, connection.id, "chat");
    const other = await db.user.create({
      data: { email: `extra-${suffix}@architecture.invalid`, name: "Extra fixture", passwordHash },
    });
    const extra = await db.tenantMembership.create({
      data: { tenantId: composed.tenant.id, userId: other.id, roleId: composed.roles.agent.id },
    });
    await db.productMembershipAccess.create({
      data: {
        tenantId: composed.tenant.id,
        productId: product.id,
        membershipId: extra.id,
        createdByUserId: actor.id,
      },
    });
    assert.ok(
      (await audit.preview(composed.tenant.id)).issues.some(
        (i) => i.code === "LEGACY_ALLOCATION_ABOVE_SNAPSHOT",
      ),
    );
    await db.tenantMembership.update({ where: { id: extra.id }, data: { status: "DISABLED" } });
    assert.equal(
      complete(await audit.preview(composed.tenant.id)).allocations.products[0].usedUsers,
      1,
    );
    assert.ok(!JSON.stringify(seatReport).includes("DO_NOT_SERIALIZE_PRIVATE_NOTE"));
    checks.push(
      "frozen product seats match runtime permissions, over-allocation is diagnosed and inactive memberships do not consume active seats; raw product notes omitted",
    );
    const portalCase = await fixture({
      features: { ...features, subscriptions: true },
      composition: [],
    });
    const portalRole = await db.role.create({
      data: {
        tenantId: portalCase.tenant.id,
        key: "customer_portal",
        name: "Portal fixture",
        permissions: {
          create: [{ permissionId: "tickets.read" }, { permissionId: "tickets.create" }],
        },
      },
    });
    const customer = await db.customer.create({
      data: { tenantId: portalCase.tenant.id, name: "Synthetic portal customer" },
    });
    const branch = await db.customerBranch.create({
      data: {
        tenantId: portalCase.tenant.id,
        customerId: customer.id,
        name: "Main",
        city: "Synthetic",
        state: "SP",
      },
    });
    const contact = await db.contact.create({
      data: {
        tenantId: portalCase.tenant.id,
        customerId: customer.id,
        name: "DO_NOT_SERIALIZE_CONTACT",
        phone: "5511990000011",
        normalizedPhone: "5511990000011",
      },
    });
    await db.customerPortalAccess.create({
      data: {
        tenantId: portalCase.tenant.id,
        customerId: customer.id,
        contactId: contact.id,
        membershipId: portalCase.member.id,
        userId: user.id,
        login: user.email,
        branchId: branch.id,
        accessProfile: "FULL_ACCESS",
      },
    });
    const portalReport = complete(await audit.preview(portalCase.tenant.id));
    assert.equal(portalReport.permissions.contextsCompared, 2);
    assert.ok(
      !portalReport.permissions.differences.some((d) => d.context === "customer_portal_access"),
    );
    await control.importLegacy(portalCase.tenant.id, current);
    const portalPermissions = await moduleAwarePermissions(
      db,
      portalCase.tenant.id,
      {},
      {
        key: "customer_portal",
        permissions: [{ permissionId: "tickets.read" }, { permissionId: "tickets.create" }],
      },
      portalCase.member.id,
    );
    assert.deepEqual(portalPermissions.sort(), ["tickets.create", "tickets.read"]);
    await db.role.update({ where: { id: portalRole.id }, data: { active: false } });
    const unavailable = complete(await audit.preview(portalCase.tenant.id));
    assert.equal(unavailable.permissions.portalContextsUnavailable, 1);
    assert.ok(!JSON.stringify(portalReport).includes("DO_NOT_SERIALIZE_CONTACT"));
    checks.push(
      "Portal profile exception is compared separately from internal membership; inactive portal profile is reported unavailable without exposing contact data",
    );
    const snapshotAudit = new ControlReconciliationService({
      $transaction: (
        callback: (tx: Prisma.TransactionClient) => Promise<unknown>,
        options: unknown,
      ) =>
        db.$transaction(
          async (tx) => {
            let switched = false;
            const proxy = new Proxy(tx, {
              get(target, key, receiver) {
                if (key === "tenant")
                  return new Proxy(target.tenant, {
                    get(delegate, method, delegatedReceiver) {
                      if (method === "findUnique")
                        return async (args: Prisma.TenantFindUniqueArgs) => {
                          const result = await delegate.findUnique(args);
                          if (!switched) {
                            switched = true;
                            await db.tenant.update({
                              where: { id: changed.tenant.id },
                              data: { maxUsers: 999 },
                            });
                            await db.tenantSubscription.update({
                              where: { id: changed.sub.id },
                              data: {
                                featuresSnapshot: { ...features, subscriptions: true, chat: false },
                              },
                            });
                          }
                          return result;
                        };
                      return Reflect.get(delegate, method, delegatedReceiver);
                    },
                  });
                return Reflect.get(target, key, receiver);
              },
            });
            return callback(proxy);
          },
          options as { isolationLevel: "RepeatableRead" },
        ),
    } as never);
    const consistent = complete(await snapshotAudit.preview(changed.tenant.id));
    assert.equal(consistent.limits.before.maxUsers, 20);
    assert.equal(consistent.features.before.chat, true);
    const fresh = complete(await audit.preview(changed.tenant.id));
    assert.equal(fresh.limits.before.maxUsers, 999);
    assert.equal(fresh.features.before.chat, false);
    await db.tenant.update({ where: { id: changed.tenant.id }, data: { maxUsers: null } });
    await db.tenantSubscription.update({
      where: { id: changed.sub.id },
      data: { featuresSnapshot: { ...features, subscriptions: true } },
    });
    checks.push(
      "concurrent tenant/snapshot writes are invisible inside the report snapshot and visible to a subsequent fresh report",
    );
    const capped = await fixture();
    const bulk = Array.from({ length: 501 }, (_, index) => ({
      id: randomUUID(),
      email: `cap-${index}-${suffix}@architecture.invalid`,
      name: "Synthetic cap fixture",
      passwordHash,
    }));
    await db.user.createMany({ data: bulk });
    await db.tenantMembership.createMany({
      data: bulk.map((u) => ({
        tenantId: capped.tenant.id,
        userId: u.id,
        roleId: capped.roles.agent.id,
      })),
    });
    const cappedReport = await audit.preview(capped.tenant.id);
    assert.equal(cappedReport.complete, false);
    assert.equal(cappedReport.assessment, "blocked");
    assert.ok(cappedReport.issues.some((i) => i.code === "REPORT_SCOPE_LIMIT"));
    checks.push(
      "bounded scope rejects an oversized tenant report instead of silently truncating and claiming parity",
    );
    const fingerprintBeforeRoot = complete(await audit.preview(normal.tenant.id));
    const stateBeforeRoot = await stateHash();
    process.env.TRIXUS_ROOT_TENANT_ID = normal.tenant.id;
    const fingerprintAfterRoot = complete(await audit.preview(normal.tenant.id));
    assert.notEqual(
      fingerprintAfterRoot.snapshotFingerprint,
      fingerprintBeforeRoot.snapshotFingerprint,
    );
    assert.equal(fingerprintAfterRoot.rootResolution.source, "environment");
    assert.equal(await stateHash(), stateBeforeRoot);
    process.env.TRIXUS_ROOT_TENANT_ID = "";
    const beforeCatalogue = complete(await audit.preview(composed.tenant.id));
    await db.catalogProduct.update({
      where: { id: product.id },
      data: { status: "INACTIVE", archivedAt: new Date() },
    });
    const archivedCatalogue = complete(await audit.preview(composed.tenant.id));
    assert.notEqual(archivedCatalogue.snapshotFingerprint, beforeCatalogue.snapshotFingerprint);
    assert.ok(archivedCatalogue.issues.some((i) => i.code === "CATALOGUE_PRODUCT_NOT_ACTIVE"));
    assert.equal(archivedCatalogue.permissions.differences.length, 0);
    await db.catalogProduct.update({ where: { id: product.id }, data: { moduleKey: "campaigns" } });
    assert.ok(
      (await audit.preview(composed.tenant.id)).issues.some(
        (i) => i.code === "CATALOGUE_SNAPSHOT_MISMATCH",
      ),
    );
    await db.catalogProduct.update({
      where: { id: product.id },
      data: { status: "ACTIVE", archivedAt: null, moduleKey: "tickets" },
    });
    const hugeItems = await fixture({
      composition: [
        {
          productId: product.id,
          moduleKey: "tickets",
          items: Array.from({ length: 5001 }, () => ({ kind: "IGNORED_FIXTURE_ITEM" })),
        },
      ],
    });
    assert.ok(
      (await audit.preview(hugeItems.tenant.id)).issues.some(
        (i) => i.code === "REPORT_SCOPE_LIMIT",
      ),
    );
    checks.push(
      "fingerprint includes effective environment root and observed catalogue; inactive/archived catalogue is diagnostic only and oversized composition items fail incomplete",
    );
    // The service enforces database read-only even with a writable administrative client.
    const attemptWrite = new ControlReconciliationService({
      $transaction: (
        callback: (tx: Prisma.TransactionClient) => Promise<unknown>,
        options: unknown,
      ) =>
        db.$transaction(
          async (tx) => {
            const result = await callback(tx);
            const [mode] = await tx.$queryRaw<
              Array<{ ro: string; isolation: string }>
            >`SELECT current_setting('transaction_read_only') AS ro, current_setting('transaction_isolation') AS isolation`;
            assert.equal(mode.ro, "on");
            assert.equal(mode.isolation, "repeatable read");
            await tx.$executeRaw`INSERT INTO platform_settings (key,value) VALUES ('architecture_forbidden_preview','{}')`;
            return result;
          },
          options as { isolationLevel: "RepeatableRead" },
        ),
    } as never);
    await assert.rejects(
      attemptWrite.preview(normal.tenant.id),
      (error: unknown) => (error as { meta?: { code?: string } }).meta?.code === "25006",
    );
    assert.equal(
      await db.platformSetting.count({ where: { key: "architecture_forbidden_preview" } }),
      0,
    );
    checks.push(
      "RepeatableRead READ ONLY is real PostgreSQL state and rejects a future accidental write with SQLSTATE 25006",
    );
    const role = "trixus_reconcile_" + randomBytes(6).toString("hex"),
      rolePassword = randomBytes(24).toString("hex");
    await db.$executeRawUnsafe(
      `CREATE ROLE "${role}" LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '${rolePassword}'`,
    );
    await db.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO "${role}"`);
    const reads: Record<string, string[]> = {
      tenants: ["id", "status", "maxUsers", "maxConnections", "featureOverrides", "limitOverrides"],
      tenant_subscriptions: [
        "id",
        "tenantId",
        "planId",
        "status",
        "createdAt",
        "revision",
        "featuresSnapshot",
        "limitsSnapshot",
        "compositionSnapshot",
      ],
      plans: ["id", "code"],
      platform_settings: ["key", "value"],
      tenant_memberships: ["id", "tenantId", "userId", "roleId", "status"],
      users: ["id", "status"],
      roles: ["id", "tenantId", "key", "active", "metadata"],
      role_permissions: ["roleId", "permissionId"],
      customer_portal_accesses: [
        "id",
        "tenantId",
        "membershipId",
        "active",
        "contactId",
        "customerId",
        "branchId",
        "departmentId",
        "accessProfile",
      ],
      contacts: ["id", "tenantId", "active", "archivedAt"],
      customers: ["id", "tenantId", "status", "archivedAt"],
      customer_branches: ["id", "tenantId", "customerId", "status", "archivedAt"],
      customer_departments: ["id", "tenantId", "customerId", "active", "archivedAt"],
      product_membership_access: ["tenantId", "productId", "membershipId", "active"],
      product_connection_access: ["tenantId", "productId", "connectionId", "active"],
      messaging_connections: ["id", "tenantId", "status", "archivedAt"],
      catalog_products: ["id", "moduleKey", "status", "archivedAt"],
    };
    for (const [table, columns] of Object.entries(reads))
      await db.$executeRawUnsafe(
        `GRANT SELECT (${columns.map((c) => `"${c}"`).join(",")}) ON "${table}" TO "${role}"`,
      );
    const readUrl = new URL(url);
    readUrl.username = role;
    readUrl.password = rolePassword;
    readonly = new PrismaClient({ datasourceUrl: readUrl.toString() });
    const restricted = complete(
      await new ControlReconciliationService(readonly as never).preview(normal.tenant.id),
    );
    assert.equal(restricted.assessment, "parity_observed");
    for (const sql of [
      'SELECT "passwordHash" FROM users LIMIT 0',
      "SELECT email FROM users LIMIT 0",
      "SELECT * FROM commercial_contracts LIMIT 0",
      "UPDATE platform_settings SET value='{}' WHERE false",
    ])
      await assert.rejects(
        readonly.$queryRawUnsafe(sql),
        (error: unknown) => (error as { meta?: { code?: string } }).meta?.code === "42501",
      );
    checks.push(
      "column-limited read role runs reconciliation and cannot read credentials/personal email/commercial contracts or write policy",
    );
    // Keep the mutation flag disabled: diagnosis is available to global readers before migration.
    process.env.TRIXUS_CONTROL_ENTITLEMENTS_ENABLED = "false";
    const identity = await startServiceApplication(IdentityModule, 0);
    apps.push(identity);
    const api = await startServiceApplication(ControlModule, 0);
    apps.push(api);
    const reader = await db.user.create({
      data: {
        email: `readonly-${suffix}@architecture.invalid`,
        name: "Global reader fixture",
        passwordHash,
        platformRole: "READONLY",
      },
    });
    const login = async (email: string, path = "/api/auth/platform/login", tenantSlug?: string) => {
      const response = await fetch((await identity.getUrl()) + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, ...(tenantSlug ? { tenantSlug } : {}) }),
      });
      assert.equal(response.status, 201);
      const body = (await response.json()) as { accessToken: string };
      assert.equal(typeof body.accessToken, "string");
      return body.accessToken;
    };
    const globalToken = await login(reader.email),
      internalToken = await login(user.email, "/api/auth/tenant/login", normal.tenant.slug);
    const endpoint =
      (await api.getUrl()) + `/api/platform/control/tenants/${normal.tenant.id}/reconciliation`;
    assert.equal((await fetch(endpoint)).status, 401);
    assert.equal(
      (await fetch(endpoint, { headers: { Authorization: `Bearer ${internalToken}` } })).status,
      403,
    );
    const http = await fetch(endpoint, { headers: { Authorization: `Bearer ${globalToken}` } });
    assert.equal(http.status, 200);
    const httpReport = (await http.json()) as { readOnly: boolean; migrationAuthorized: boolean };
    assert.equal(httpReport.readOnly, true);
    assert.equal(httpReport.migrationAuthorized, false);
    const text = JSON.stringify(httpReport);
    for (const secret of [
      actor.email,
      user.email,
      passwordHash,
      process.env.JWT_REFRESH_SECRET!,
      process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN!,
    ])
      assert.ok(!text.includes(secret));
    checks.push(
      "HTTP requires global read authority, refuses tenant/anonymous contexts, works with mutation flag off and emits no fixture credentials",
    );
    process.stdout.write(
      JSON.stringify({
        result: "CONTROL_RECONCILIATION_ISOLATED_PROOF_PASSED",
        checks,
        externalMessagesSent: false,
        currentEnvironmentsChanged: false,
      }) + "\n",
    );
  } finally {
    for (const app of apps.reverse()) await app.close();
    await readonly?.$disconnect();
    await db.$disconnect();
  }
}
void main().catch((error) => {
  process.stderr.write(
    `CONTROL_RECONCILIATION_ISOLATED_PROOF_FAILED: ${error instanceof Error ? error.message : "unknown"}\n`,
  );
  process.exitCode = 1;
});
