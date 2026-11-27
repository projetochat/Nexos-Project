import { Prisma } from "../generated/prisma";
import { normalizeSearchText } from "./search-text";
type Reader = Pick<Prisma.TransactionClient, "$queryRaw">;
type Scope = { tenantId: string; tenantField?: string } | { globalCatalog: true };
type Model = (typeof Prisma.dmmf.datamodel.models)[number];
const models = new Map(Prisma.dmmf.datamodel.models.map((model) => [model.name, model]));
const identifier = (value: string) => {
  if (!/^[A-Za-z_][A-Za-z_0-9]*$/.test(value)) throw Error("SEARCH_IDENTIFIER_INVALID");
  return Prisma.raw(`"${value}"`);
};
/** PostgreSQL NFKD + alphanumeric projection matches the frontend without extensions. */
export function searchSqlText(value: Prisma.Sql) {
  return Prisma.sql`regexp_replace(lower(normalize(coalesce(${value}, ''),NFKD)),'[^[:alnum:]]','','g')`;
}
function leaves(value: unknown, path: string[] = []): Array<{ path: string[]; query: string }> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const row = value as Record<string, unknown>;
  if (typeof row.contains === "string") return [{ path, query: row.contains }];
  return Object.entries(row).flatMap(([key, entry]) => {
    if (["some", "is"].includes(key)) return leaves(entry, path);
    if (["AND", "OR", "NOT", "none", "every", "isNot"].includes(key)) return [];
    return leaves(entry, [...path, key]);
  });
}
async function matchingIds(
  db: Reader,
  modelName: string,
  scope: Scope,
  terms: ReturnType<typeof leaves>,
) {
  const root = models.get(modelName);
  if (!root) throw Error("SEARCH_MODEL_INVALID");
  const joins: Prisma.Sql[] = [],
    aliases = new Map<string, { model: Model; alias: string }>([
      ["", { model: root, alias: "s0" }],
    ]);
  const column = (model: Model, alias: string, name: string) => {
    const field = model.fields.find((field) => field.name === name && field.kind === "scalar");
    if (!field) throw Error("SEARCH_FIELD_INVALID");
    return Prisma.sql`${identifier(alias)}.${identifier(field.dbName ?? field.name)}`;
  };
  function fieldPath(path: string[]) {
    let node = aliases.get("")!;
    for (let i = 0; i < path.length - 1; i++) {
      const key = path.slice(0, i + 1).join(".");
      const cached = aliases.get(key);
      if (cached) {
        node = cached;
        continue;
      }
      const relation = node.model.fields.find(
        (field) => field.name === path[i] && field.kind === "object",
      );
      if (!relation) throw Error("SEARCH_RELATION_INVALID");
      const target = models.get(relation.type);
      if (!target) throw Error("SEARCH_TARGET_INVALID");
      const alias = `s${aliases.size}`;
      const inverse = !relation.relationFromFields?.length
        ? target.fields.find(
            (field) =>
              field.kind === "object" &&
              field.type === node.model.name &&
              field.relationName === relation.relationName &&
              field.relationFromFields?.length,
          )
        : null;
      const from = relation.relationFromFields?.length
        ? relation.relationFromFields
        : inverse?.relationToFields;
      const to = relation.relationFromFields?.length
        ? relation.relationToFields
        : inverse?.relationFromFields;
      if (!from?.length || !to || from.length !== to.length)
        throw Error("SEARCH_RELATION_KEYS_INVALID");
      const on = from.map(
        (name, index) =>
          Prisma.sql`${column(node.model, node.alias, name)} = ${column(target, alias, to[index])}`,
      );
      joins.push(
        Prisma.sql`LEFT JOIN ${identifier(target.dbName ?? target.name)} AS ${identifier(alias)} ON ${Prisma.join(on, " AND ")}`,
      );
      node = { model: target, alias };
      aliases.set(key, node);
    }
    return column(node.model, node.alias, path[path.length - 1]);
  }
  const conditions = terms
    .filter((term) => normalizeSearchText(term.query))
    .map(
      (term) =>
        Prisma.sql`strpos(${searchSqlText(fieldPath(term.path))}, ${normalizeSearchText(term.query)}) > 0`,
    );
  if (!conditions.length) return null;
  const tenant =
    "tenantId" in scope
      ? Prisma.sql`${column(root, "s0", scope.tenantField ?? "tenantId")} = ${scope.tenantId}`
      : Prisma.sql`TRUE`;
  const rows = await db.$queryRaw<Array<{ id: string }>>(
    Prisma.sql`SELECT DISTINCT ${column(root, "s0", "id")} AS id FROM ${identifier(root.dbName ?? root.name)} AS "s0" ${joins.length ? Prisma.join(joins, " ") : Prisma.empty} WHERE ${tenant} AND (${Prisma.join(conditions, " OR ")})`,
  );
  return rows.map((row) => row.id);
}
function pureSearch(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  if (typeof row.contains === "string")
    return Object.keys(row).every((key) => key === "contains" || key === "mode");
  const entries = Object.entries(row);
  return (
    entries.length === 1 &&
    !["AND", "OR", "NOT", "every", "none", "isNot"].includes(entries[0][0]) &&
    pureSearch(entries[0][1])
  );
}
/** Normalize pure search branches only; never flatten sibling access/status predicates. */
export async function foldedSearchWhere<T>(
  db: Reader,
  model: string,
  scope: Scope,
  value: T,
): Promise<T> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const out = { ...value } as Record<string, unknown>;
  for (const key of ["AND", "NOT"]) {
    if (Array.isArray(out[key]))
      out[key] = await Promise.all(
        (out[key] as unknown[]).map((row) => foldedSearchWhere(db, model, scope, row)),
      );
    else if (out[key] && typeof out[key] === "object")
      out[key] = await foldedSearchWhere(db, model, scope, out[key]);
  }
  for (const [key, entry] of Object.entries(out)) {
    if (["AND", "OR", "NOT"].includes(key) || !pureSearch({ [key]: entry })) continue;
    const terms = leaves({ [key]: entry });
    if (!terms.length) continue;
    const ids = await matchingIds(db, model, scope, terms);
    delete out[key];
    if (ids)
      out.AND = [
        ...(Array.isArray(out.AND) ? out.AND : out.AND ? [out.AND] : []),
        { OR: [{ [key]: entry }, { id: { in: ids } }] },
      ];
  }
  if (Array.isArray(out.OR)) {
    const original = out.OR as unknown[];
    if (original.length && original.every(pureSearch)) {
      const terms = original.flatMap((row) => leaves(row));
      if (terms.length) {
        const ids = await matchingIds(db, model, scope, terms);
        if (ids)
          out.OR = [
            ...original.filter((row) =>
              leaves(row).some((term) => normalizeSearchText(term.query)),
            ),
            { id: { in: ids } },
          ];
        else delete out.OR;
      }
    } else {
      const retained = original.filter(
        (row) =>
          !(
            pureSearch(row) &&
            leaves(row).length &&
            leaves(row).every((term) => !normalizeSearchText(term.query))
          ),
      );
      out.OR = await Promise.all(retained.map((row) => foldedSearchWhere(db, model, scope, row)));
    }
  }
  return out as T;
}
