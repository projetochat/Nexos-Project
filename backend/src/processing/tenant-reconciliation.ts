import { createHash } from "node:crypto";
import { Prisma, PrismaClient } from "../generated/prisma";
import { ROOT_TENANT_REGISTRY_KEY } from "../auth/root-tenant-registry";
import { RECONCILIATION_TABLES } from "./reconciliation-tables";
export type ReconciliationRow = {
  id: string;
  sha256: string;
  exactValues: Record<string, string | null>;
  relations: Record<string, unknown>;
  timestamps: Record<string, unknown>;
  state: Record<string, unknown>;
};
export type TenantReconciliation = {
  tenantId: string;
  tables: Record<string, { rows: ReconciliationRow[]; count: number }>;
  relationScopeCandidates: Array<{
    constraint: string;
    childTable: string;
    parentTable: string;
    count: string;
  }>;
};
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
/** Read-only point-in-time DB snapshot; no data content, credentials or dataURLs are exported. */
export async function reconcileTenant(
  db: PrismaClient,
  tenantId: string,
): Promise<TenantReconciliation> {
  return db.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      const result: TenantReconciliation = { tenantId, tables: {}, relationScopeCandidates: [] };
      const metadata = await tx.$queryRaw<
        Array<{ table_name: string; column_name: string; data_type: string }>
      >(
        Prisma.sql`SELECT table_name,column_name,data_type FROM information_schema.columns WHERE table_schema='public'`,
      );
      for (const descriptor of RECONCILIATION_TABLES) {
        const { table, owner, keys } = descriptor;
        const columns = metadata.filter((x) => x.table_name === table).map((x) => x.column_name);
        if (!columns.length || ![owner, ...keys].every((key) => columns.includes(key)))
          throw Error("RECONCILIATION_SCHEMA_SCOPE_MISMATCH:" + table);
        const exactColumns = columns.filter(
          (key) =>
            metadata.some(
              (c) =>
                c.table_name === table &&
                c.column_name === key &&
                [
                  "bigint",
                  "integer",
                  "smallint",
                  "numeric",
                  "decimal",
                  "real",
                  "double precision",
                ].includes(c.data_type),
            ) ||
            /Cents$/.test(key) ||
            [
              "quantity",
              "version",
              "revision",
              "contractRevision",
              "number",
              "lastNumber",
              "year",
            ].includes(key),
        );
        const values = exactColumns.flatMap((column) => [
          Prisma.sql`${column}::text`,
          Prisma.sql`to_jsonb(x)->>${column}`,
        ]);
        const rows = await tx.$queryRaw<
          Array<{ id: string; row: string; exactValues: Record<string, string | null> }>
        >(
          Prisma.sql`SELECT jsonb_build_array(${Prisma.join(keys.map((key) => Prisma.raw('x."' + key + '"')))})::text AS id,row_to_json(x)::text AS row,${values.length ? Prisma.sql`jsonb_build_object(${Prisma.join(values)})` : Prisma.sql`'{}'::jsonb`} AS "exactValues" FROM ${Prisma.raw('"' + table + '"')} x WHERE x.${Prisma.raw('"' + owner + '"')}=${tenantId} ORDER BY 1,row_to_json(x)::text`,
        );
        result.tables[table] = {
          count: rows.length,
          rows: rows.map((row) => {
            const data = JSON.parse(row.row) as Record<string, unknown>;
            return {
              id: row.id,
              sha256: hash(row.row),
              exactValues: row.exactValues,
              relations: Object.fromEntries(
                Object.entries(data).filter(
                  ([key]) => key.endsWith("Id") || key.endsWith("_id") || key === "protocol",
                ),
              ),
              timestamps: Object.fromEntries(
                Object.entries(data).filter(([key]) => key.endsWith("At") || key.endsWith("_at")),
              ),
              state: Object.fromEntries(
                Object.entries(data).filter(([key]) =>
                  [
                    "status",
                    "version",
                    "attempts",
                    "sentCount",
                    "failedCount",
                    "readCount",
                    "eligibleCount",
                  ].includes(key),
                ),
              ),
            };
          }),
        };
      }
      const rolePermissions = await tx.$queryRaw<Array<{ row: string }>>(
        Prisma.sql`SELECT row_to_json(p)::text AS row FROM role_permissions p JOIN roles r ON r.id=p."roleId" WHERE r."tenantId"=${tenantId} ORDER BY p."roleId",p."permissionId"`,
      );
      result.tables.role_permissions = {
        count: rolePermissions.length,
        rows: rolePermissions.map(({ row }) => {
          const data = JSON.parse(row);
          return {
            id: data.roleId + ":" + data.permissionId,
            sha256: hash(row),
            exactValues: {},
            relations: data,
            timestamps: {},
            state: {},
          };
        }),
      };
      const policy = await tx.$queryRaw<Array<{ key: string; row: string }>>(
        Prisma.sql`SELECT key,row_to_json(p)::text AS row FROM platform_settings p WHERE key IN (${"tenant_control_policy:" + tenantId},${"tenant_control_migrated:" + tenantId},${ROOT_TENANT_REGISTRY_KEY}) ORDER BY key`,
      );
      result.tables.control_policy = {
        count: policy.length,
        rows: policy.map(({ key, row }) => ({
          id: key,
          sha256: hash(row),
          exactValues: {},
          relations: { tenantId },
          timestamps: {},
          state: {},
        })),
      };
      // Shared plan context is selected through this tenant's subscriptions/history.
      for (const [table, query] of [
        [
          "referenced_plans",
          Prisma.sql`SELECT row_to_json(p)::text AS row FROM plans p WHERE p.id IN (SELECT "planId" FROM tenant_subscriptions WHERE "tenantId"=${tenantId} UNION SELECT "previousPlanId" FROM subscription_history WHERE "tenantId"=${tenantId} UNION SELECT "nextPlanId" FROM subscription_history WHERE "tenantId"=${tenantId}) ORDER BY p.id`,
        ],
        [
          "referenced_plan_versions",
          Prisma.sql`SELECT row_to_json(p)::text AS row FROM plan_versions p WHERE p."planId" IN (SELECT "planId" FROM tenant_subscriptions WHERE "tenantId"=${tenantId} UNION SELECT "previousPlanId" FROM subscription_history WHERE "tenantId"=${tenantId} UNION SELECT "nextPlanId" FROM subscription_history WHERE "tenantId"=${tenantId}) ORDER BY p.id`,
        ],
        [
          "referenced_user_access",
          Prisma.sql`SELECT row_to_json(p)::text AS row FROM (SELECT u.id,u.status,u."platformRole",u."createdAt",u."updatedAt" FROM users u WHERE u.id IN (SELECT "userId" FROM tenant_memberships WHERE "tenantId"=${tenantId} UNION SELECT "userId" FROM customer_portal_accesses WHERE "tenantId"=${tenantId})) p ORDER BY p.id`,
        ],
        [
          "shared_invoice_counters",
          Prisma.sql`SELECT row_to_json(p)::text AS row FROM invoice_counters p ORDER BY p.year`,
        ],
      ] as const) {
        const rows = await tx.$queryRaw<Array<{ row: string }>>(query);
        result.tables[table] = {
          count: rows.length,
          rows: rows.map(({ row }) => {
            const data = JSON.parse(row);
            return {
              id: String(data.id ?? data.year),
              sha256: hash(row),
              exactValues: Object.fromEntries(
                Object.keys(data)
                  .filter((k) => /Cents$/.test(k) || ["lastNumber", "version", "year"].includes(k))
                  .map((k) => [k, data[k] === null ? null : String(data[k])]),
              ),
              relations: { scope: "shared-context" },
              timestamps: Object.fromEntries(
                Object.entries(data).filter(([key]) => key.endsWith("At") || key.endsWith("_at")),
              ),
              state: Object.fromEntries(
                Object.entries(data).filter(([key]) =>
                  ["status", "platformRole", "version"].includes(key),
                ),
              ),
            };
          }),
        };
      }
      // Foreign-key candidates are evidence for review, never automatic repair:
      // some domain links intentionally cross ownership boundaries.
      const constraints = await tx.$queryRaw<
        Array<{
          name: string;
          child: string;
          parent: string;
          childKeys: string[];
          parentKeys: string[];
        }>
      >(
        Prisma.sql`SELECT c.conname AS name,child.relname AS child,parent.relname AS parent,array_agg(ca.attname::text ORDER BY k.ord) AS "childKeys",array_agg(pa.attname::text ORDER BY k.ord) AS "parentKeys" FROM pg_constraint c JOIN pg_class child ON child.oid=c.conrelid JOIN pg_namespace ns ON ns.oid=child.relnamespace JOIN pg_class parent ON parent.oid=c.confrelid JOIN LATERAL unnest(c.conkey,c.confkey) WITH ORDINALITY k(ck,pk,ord) ON true JOIN pg_attribute ca ON ca.attrelid=child.oid AND ca.attnum=k.ck JOIN pg_attribute pa ON pa.attrelid=parent.oid AND pa.attnum=k.pk WHERE c.contype='f' AND ns.nspname='public' GROUP BY c.oid,c.conname,child.relname,parent.relname`,
      );
      const quote = (v: string) => Prisma.raw('"' + v.replaceAll('"', '""') + '"');
      for (const constraint of constraints) {
        const child = RECONCILIATION_TABLES.find((t) => t.table === constraint.child),
          parent = RECONCILIATION_TABLES.find((t) => t.table === constraint.parent);
        if (!child || !parent) continue;
        const joins = constraint.childKeys.map(
          (key, i) => Prisma.sql`c.${quote(key)}=p.${quote(constraint.parentKeys[i])}`,
        );
        const [row] = await tx.$queryRaw<Array<{ count: bigint }>>(
          Prisma.sql`SELECT count(*) AS count FROM ${quote(child.table)} c JOIN ${quote(parent.table)} p ON ${Prisma.join(joins, " AND ")} WHERE c.${quote(child.owner)}=${tenantId} AND p.${quote(parent.owner)} IS DISTINCT FROM c.${quote(child.owner)}`,
        );
        if (row.count)
          result.relationScopeCandidates.push({
            constraint: constraint.name,
            childTable: child.table,
            parentTable: parent.table,
            count: String(row.count),
          });
      }
      return result;
    },
    { maxWait: 5000, timeout: 60000 },
  );
}
export function reconciliationDelta(before: TenantReconciliation, after: TenantReconciliation) {
  if (before.tenantId !== after.tenantId) throw Error("RECONCILIATION_TENANT_MISMATCH");
  const differences: Array<{
    table: string;
    id: string;
    before: string | null;
    after: string | null;
  }> = [];
  for (const table of new Set([...Object.keys(before.tables), ...Object.keys(after.tables)])) {
    const old = new Map((before.tables[table]?.rows ?? []).map((x) => [x.id, x.sha256]));
    const current = new Map((after.tables[table]?.rows ?? []).map((x) => [x.id, x.sha256]));
    for (const id of new Set([...old.keys(), ...current.keys()]))
      if (old.get(id) !== current.get(id))
        differences.push({
          table,
          id,
          before: old.get(id) ?? null,
          after: current.get(id) ?? null,
        });
  }
  return differences;
}
