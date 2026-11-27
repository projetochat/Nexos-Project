import { assertCentralAuthority } from "../auth/central-authority";
import {
  Inject,
  Injectable,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
} from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import { isUUID } from "class-validator";
import { Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import { ControlReconciliationService } from "./control-reconciliation.service";
import { ControlEntitlementsService } from "./control-entitlements.service";
import { controlPolicyEnabled, readControlPolicy } from "./control-policy";
import { lockControlLifecycle } from "./control-lifecycle-lock";
const RECEIPT_PREFIX = "tenant_control_import_receipt:";
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, canonical(item)]),
    );
  return value;
}
const fingerprint = (value: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(canonical(value)))
    .digest("hex");
export type ControlImportItem = {
  tenantId: string;
  snapshotFingerprint: string;
  sourceFingerprint: string;
  targetFingerprint: string;
  assessment: "parity_observed" | "expected_root_difference";
};
export type ControlImportManifest = {
  schemaVersion: 1;
  batchId: string;
  actorUserId: string;
  allowExpectedRoot: boolean;
  items: ControlImportItem[];
};
type Report = Awaited<ReturnType<ControlReconciliationService["preview"]>>;
function ready(report: Report, allowRoot: boolean) {
  return (
    "snapshotFingerprint" in report &&
    report.complete &&
    !report.alreadyMigrated &&
    (report.assessment === "parity_observed" ||
      (allowRoot && report.assessment === "expected_root_difference"))
  );
}
function itemFrom(report: Report): ControlImportItem {
  if (!("snapshotFingerprint" in report))
    throw new ConflictException({ code: "CONTROL_IMPORT_INCOMPLETE" });
  return {
    tenantId: report.tenantId,
    snapshotFingerprint: report.snapshotFingerprint,
    sourceFingerprint: report.source.fingerprint,
    targetFingerprint: report.target.policyFingerprint,
    assessment: report.assessment as ControlImportItem["assessment"],
  };
}
function validateManifest(value: unknown): ControlImportManifest {
  const m = value as ControlImportManifest;
  if (
    !m ||
    typeof m !== "object" ||
    Array.isArray(m) ||
    Object.keys(m).some(
      (k) => !["schemaVersion", "batchId", "actorUserId", "allowExpectedRoot", "items"].includes(k),
    ) ||
    m.schemaVersion !== 1 ||
    !isUUID(m.batchId) ||
    !isUUID(m.actorUserId) ||
    typeof m.allowExpectedRoot !== "boolean" ||
    !Array.isArray(m.items) ||
    m.items.length < 1 ||
    m.items.length > 20
  )
    throw new BadRequestException({ code: "CONTROL_IMPORT_MANIFEST_INVALID" });
  const seen = new Set<string>();
  for (const item of m.items) {
    if (
      !item ||
      typeof item !== "object" ||
      Array.isArray(item) ||
      Object.keys(item).some(
        (k) =>
          ![
            "tenantId",
            "snapshotFingerprint",
            "sourceFingerprint",
            "targetFingerprint",
            "assessment",
          ].includes(k),
      ) ||
      !isUUID(item.tenantId) ||
      seen.has(item.tenantId) ||
      !["parity_observed", "expected_root_difference"].includes(item.assessment) ||
      [item.snapshotFingerprint, item.sourceFingerprint, item.targetFingerprint].some(
        (v) => typeof v !== "string" || !/^[a-f0-9]{64}$/.test(v),
      ) ||
      (!m.allowExpectedRoot && item.assessment === "expected_root_difference")
    )
      throw new BadRequestException({ code: "CONTROL_IMPORT_MANIFEST_INVALID" });
    seen.add(item.tenantId);
  }
  return structuredClone(m);
}
@Injectable()
export class ControlLegacyImportService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ControlReconciliationService)
    private readonly reconciliation: ControlReconciliationService,
    @Inject(ControlEntitlementsService) private readonly entitlements: ControlEntitlementsService,
  ) {}
  async preview(tenantIds: string[], allowExpectedRoot: boolean, actor: AuthenticatedUser) {
    if (
      !Array.isArray(tenantIds) ||
      tenantIds.length < 1 ||
      tenantIds.length > 20 ||
      new Set(tenantIds).size !== tenantIds.length ||
      tenantIds.some((id) => !isUUID(id)) ||
      typeof allowExpectedRoot !== "boolean"
    )
      throw new BadRequestException({ code: "CONTROL_IMPORT_SELECTION_INVALID" });
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        const reports: Report[] = [];
        for (const id of tenantIds)
          reports.push(await this.reconciliation.previewInTransaction(tx, id));
        const eligible = reports.every((r) => ready(r, allowExpectedRoot));
        const manifest: ControlImportManifest | null = eligible
          ? {
              schemaVersion: 1,
              batchId: randomUUID(),
              actorUserId: actor.userId,
              allowExpectedRoot,
              items: reports.map(itemFrom),
            }
          : null;
        return {
          dryRun: true,
          mutationPerformed: false,
          eligible,
          manifest,
          planHash: manifest ? fingerprint(manifest) : null,
          reports,
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        maxWait: 5000,
        timeout: 15000,
      },
    );
  }
  async apply(input: unknown, actor: AuthenticatedUser) {
    if (!controlPolicyEnabled())
      throw new ForbiddenException({ code: "CONTROL_ENTITLEMENTS_NOT_ENABLED" });
    const manifest = validateManifest(input);
    if (manifest.actorUserId !== actor.userId)
      throw new ForbiddenException({ code: "CONTROL_IMPORT_ACTOR_MISMATCH" });
    const planHash = fingerprint(manifest);
    const results: Array<{ tenantId: string; status: string; code?: string; revision?: number }> =
      [];
    for (const item of manifest.items) {
      try {
        results.push(
          await this.prisma.$transaction(
            async (tx) => {
              await this.assertActor(tx, actor);
              await lockControlLifecycle(tx, item.tenantId);
              const key = RECEIPT_PREFIX + manifest.batchId + ":" + item.tenantId;
              const receipt = await tx.platformSetting.findUnique({
                where: { key },
                select: { value: true },
              });
              if (receipt) {
                const saved = receipt.value as Record<string, unknown> | null;
                if (
                  !saved ||
                  saved.profile !== "control.import.receipt/v1" ||
                  saved.planHash !== planHash ||
                  saved.tenantId !== item.tenantId ||
                  saved.actorUserId !== actor.userId ||
                  typeof saved.policyFingerprint !== "string"
                )
                  throw new ConflictException({ code: "CONTROL_IMPORT_RECEIPT_CONFLICT" });
                const policy = await readControlPolicy(tx, item.tenantId);
                if (
                  !policy ||
                  fingerprint(policy.sourcePolicy ?? policy) !== saved.policyFingerprint
                )
                  throw new ConflictException({ code: "CONTROL_IMPORT_RECEIPT_STATE_CHANGED" });
                return { tenantId: item.tenantId, status: "resumed", revision: policy.revision };
              }
              const report = await this.reconciliation.previewInTransaction(tx, item.tenantId);
              if (!ready(report, manifest.allowExpectedRoot))
                throw new ConflictException({ code: "CONTROL_IMPORT_REVIEW_REQUIRED" });
              if (fingerprint(itemFrom(report)) !== fingerprint(item))
                throw new ConflictException({ code: "CONTROL_IMPORT_SNAPSHOT_CHANGED" });
              const policy = await this.entitlements.importLegacyInTransaction(
                tx,
                item.tenantId,
                actor,
              );
              await tx.platformSetting.create({
                data: {
                  key,
                  value: {
                    profile: "control.import.receipt/v1",
                    planHash,
                    tenantId: item.tenantId,
                    actorUserId: actor.userId,
                    sourceFingerprint: item.sourceFingerprint,
                    policyFingerprint: fingerprint(policy),
                    revision: policy.revision,
                  },
                  updatedByUserId: actor.userId,
                },
              });
              await tx.platformAuditLog.create({
                data: {
                  actorUserId: actor.userId,
                  actorPlatformRole: "ADMIN",
                  action: "control.legacy_import.applied",
                  targetType: "tenant",
                  targetId: item.tenantId,
                  tenantId: item.tenantId,
                  metadataJson: {
                    batchId: manifest.batchId,
                    planHash,
                    sourceFingerprint: item.sourceFingerprint,
                  },
                },
              });
              return { tenantId: item.tenantId, status: "applied", revision: policy.revision };
            },
            {
              isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
              maxWait: 5000,
              timeout: 15000,
            },
          ),
        );
      } catch (error) {
        const response = error instanceof HttpException ? error.getResponse() : null;
        const code =
          response && typeof response === "object" && "code" in response
            ? String(response.code)
            : error && typeof error === "object" && "code" in error && error.code === "P2034"
              ? "CONTROL_IMPORT_SERIALIZATION_CONFLICT"
              : "CONTROL_IMPORT_OUTCOME_UNKNOWN";
        results.push({
          tenantId: item.tenantId,
          status: error instanceof HttpException ? "rejected" : "unknown",
          code,
        });
      }
    }
    return {
      batchId: manifest.batchId,
      planHash,
      complete: results.every((x) => x.status === "applied" || x.status === "resumed"),
      results,
    };
  }
  private async assertActor(tx: Prisma.TransactionClient, actor: AuthenticatedUser) {
    const { centralPermissions } = await assertCentralAuthority(tx, actor);
    if (
      !centralPermissions.includes("platform.tenants.read") ||
      !centralPermissions.includes("platform.tenants.update")
    )
      throw new ForbiddenException({ code: "PLATFORM_PERMISSION_DENIED" });
    if (
      await tx.impersonationSession.findFirst({
        where: { actorUserId: actor.userId, status: "ACTIVE", expiresAt: { gt: new Date() } },
        select: { id: true },
      })
    )
      throw new ForbiddenException({ code: "IMPERSONATION_HIGH_RISK_ACTION_BLOCKED" });
  }
}
