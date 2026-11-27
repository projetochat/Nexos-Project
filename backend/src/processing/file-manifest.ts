import { createHash } from "node:crypto";
import { constants, promises as fs } from "node:fs";
import { isAbsolute, resolve, relative, sep } from "node:path";
import { Prisma, PrismaClient } from "../generated/prisma";
export type FileManifestEntry = {
  id: string;
  tenantId: string;
  kind: "object" | "database-inline";
  owner: string;
  key: string;
  sha256: string | null;
  expectedSha256: string | null;
  bytes: number | null;
  references: string[];
  referenceStates: { id: string; state: string }[];
  state: string;
  cleanup: string;
};
async function privatePath(root: string, key: string, tenantId: string) {
  if (
    !isAbsolute(root) ||
    key.includes("..") ||
    key.includes("\\") ||
    !key.startsWith(`tenants/${tenantId}/`)
  )
    throw Error("MANIFEST_FOREIGN_OR_INVALID_PATH");
  const target = resolve(root, key);
  if (!target.startsWith(resolve(root) + sep)) throw Error("MANIFEST_PATH_ESCAPE");
  let path = resolve(root);
  if ((await fs.lstat(path)).isSymbolicLink()) throw Error("MANIFEST_SYMLINK");
  for (const part of relative(root, target).split(sep)) {
    path = resolve(path, part);
    try {
      if ((await fs.lstat(path)).isSymbolicLink()) throw Error("MANIFEST_SYMLINK");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return target;
      throw error;
    }
  }
  return target;
}
async function readPrivateFile(root: string, path: string) {
  const handle = await fs.open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    if (!(await handle.stat()).isFile()) throw Error("MANIFEST_NON_REGULAR_OBJECT");
    // Linux operator utility: verify the opened descriptor, not a re-resolved symlink.
    const actual = await fs.realpath(`/proc/self/fd/${handle.fd}`);
    const base = await fs.realpath(root);
    const expected = resolve(root, relative(root, path));
    if (!actual.startsWith(base + sep) || actual !== expected) throw Error("MANIFEST_PATH_ESCAPE");
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}
/** Explicit private roots only; never resolves URLs or silently falls back to current files. */
export async function manifestTenantFiles(
  db: PrismaClient,
  tenantId: string,
  roots: { messages: string; tickets: string },
): Promise<FileManifestEntry[]> {
  if (
    !/^[A-Za-z0-9:_-]+$/.test(tenantId) ||
    !isAbsolute(roots.messages) ||
    !isAbsolute(roots.tickets)
  )
    throw Error("MANIFEST_EXPLICIT_SCOPE_REQUIRED");
  const result: FileManifestEntry[] = [];
  const messages = await db.message.findMany({
    where: { tenantId, mediaStorageKey: { not: null } },
    select: {
      id: true,
      mediaStorageKey: true,
      mediaSha256: true,
      mediaChecksum: true,
      mediaSize: true,
      mediaState: true,
    },
  });
  const tickets = await db.ticketAttachment.findMany({
    where: { tenantId },
    select: {
      id: true,
      objectKey: true,
      checksum: true,
      sizeBytes: true,
      status: true,
      deletedAt: true,
      storageProvider: true,
    },
  });
  const references = new Map<
    string,
    Array<{
      id: string;
      owner: string;
      expected: string | null;
      bytes: number | null;
      state: string;
    }>
  >();
  for (const m of messages)
    if (m.mediaStorageKey) {
      const key = "messages:" + m.mediaStorageKey;
      const refs = references.get(key) ?? [];
      refs.push({
        id: m.id,
        owner: "chat",
        expected: m.mediaSha256 ?? m.mediaChecksum,
        bytes: m.mediaSize,
        state: String(m.mediaState),
      });
      references.set(key, refs);
    }
  for (const t of tickets) {
    if (t.storageProvider !== "local") {
      result.push({
        id: t.id,
        tenantId,
        kind: "object",
        owner: "tickets",
        key: t.objectKey,
        sha256: null,
        expectedSha256: t.checksum,
        bytes: t.sizeBytes,
        references: [t.id],
        referenceStates: [{ id: t.id, state: t.deletedAt ? "deleted-reference" : t.status }],
        state: "unsupported-provider:" + t.storageProvider,
        cleanup: "Provider reconciliation required; no remote read or deletion",
      });
      continue;
    }
    const key = "tickets:" + t.objectKey;
    const refs = references.get(key) ?? [];
    refs.push({
      id: t.id,
      owner: "tickets",
      expected: t.checksum,
      bytes: t.sizeBytes,
      state: t.deletedAt ? "deleted-reference" : t.status,
    });
    references.set(key, refs);
  }
  for (const [composite, refs] of references) {
    const split = composite.indexOf(":"),
      kind = composite.slice(0, split) as keyof typeof roots,
      key = composite.slice(split + 1),
      path = await privatePath(roots[kind], key, tenantId);
    if (!key.startsWith(`tenants/${tenantId}/${kind}/`))
      throw Error("MANIFEST_DOMAIN_PREFIX_MISMATCH");
    let body: Buffer | null = null;
    try {
      body = await readPrivateFile(roots[kind], path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    const sha = body ? createHash("sha256").update(body).digest("hex") : null;
    result.push({
      id: refs[0].id,
      tenantId,
      kind: "object",
      owner: refs[0].owner,
      key,
      sha256: sha,
      expectedSha256: refs[0].expected,
      bytes: body?.length ?? null,
      references: refs.map((r) => r.id),
      referenceStates: refs.map((r) => ({ id: r.id, state: r.state })),
      state: !body
        ? "missing"
        : refs.every(
              (r) =>
                (!r.expected || r.expected === sha) && (r.bytes == null || r.bytes === body.length),
            )
          ? "verified"
          : "mismatch",
      cleanup: "Domain cleanup/outbox only; no age-based deletion introduced",
    });
  }
  // Include orphan physical files as candidates for reconciliation, never delete them here.
  for (const kind of ["messages", "tickets"] as const) {
    const prefix = `tenants/${tenantId}/${kind}`;
    const directory = await privatePath(roots[kind], prefix + "/", tenantId);
    const walk = async (folder: string): Promise<void> => {
      let entries;
      try {
        entries = await fs.readdir(folder, { withFileTypes: true });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
        throw error;
      }
      for (const entry of entries) {
        if (entry.isSymbolicLink()) throw Error("MANIFEST_SYMLINK");
        const path = resolve(folder, entry.name);
        if (entry.isDirectory()) {
          await walk(path);
          continue;
        }
        if (!entry.isFile()) throw Error("MANIFEST_NON_REGULAR_OBJECT");
        const key = relative(roots[kind], path).split(sep).join("/");
        if (references.has(kind + ":" + key)) continue;
        const bytes = await readPrivateFile(roots[kind], path);
        result.push({
          id: "orphan:" + key,
          tenantId,
          kind: "object",
          owner: kind === "messages" ? "chat" : "tickets",
          key,
          sha256: createHash("sha256").update(bytes).digest("hex"),
          expectedSha256: null,
          bytes: bytes.length,
          references: [],
          referenceStates: [],
          state: "unreferenced",
          cleanup: "Manual/reference reconciliation required; not automatically expired",
        });
      }
    };
    await walk(directory);
  }
  for (const table of [
    { table: "quick_replies", key: "id", owner: "tenantId" },
    { table: "campaign_attachments", key: "campaignId", owner: "tenantId" },
    { table: "schedules", key: "id", owner: "tenantId" },
    { table: "messaging_connections", key: "id", owner: "tenantId" },
    { table: "task_definitions", key: "id", owner: "tenantId" },
    { table: "contacts", key: "id", owner: "tenantId" },
    { table: "tenants", key: "id", owner: "id" },
    { table: "users", key: "id", owner: null },
  ]) {
    const { table: name, key, owner } = table;
    const rows = await db.$queryRaw<Array<{ id: string; row: string }>>(
      name === "users"
        ? Prisma.sql`SELECT id,json_build_object('avatar_url',avatar_url)::text AS row FROM users WHERE id IN (SELECT "userId" FROM tenant_memberships WHERE "tenantId"=${tenantId} UNION SELECT "userId" FROM customer_portal_accesses WHERE "tenantId"=${tenantId})`
        : Prisma.sql`SELECT ${Prisma.raw('"' + key + '"')} AS id,row_to_json(x)::text AS row FROM ${Prisma.raw('"' + name + '"')} x WHERE ${Prisma.raw('"' + owner + '"')}=${tenantId}`,
    );
    for (const row of rows) {
      const inspect = (value: unknown, field: string) => {
        if (typeof value === "string" && value.startsWith("data:")) {
          const match = /^data:([^;,]+);base64,([A-Za-z0-9+/=\r\n]*)$/.exec(value);
          const bytes = match ? Buffer.from(match[2], "base64") : null;
          result.push({
            id: row.id + ":" + field,
            tenantId,
            kind: "database-inline",
            owner: name,
            key: "db://" + name + "/" + row.id + "/" + field,
            sha256: bytes ? createHash("sha256").update(bytes).digest("hex") : null,
            expectedSha256: null,
            bytes: bytes?.length ?? null,
            references: [row.id],
            referenceStates: [{ id: row.id, state: "inline" }],
            state: bytes ? "verified-inline" : "unclassified-data-url",
            cleanup: "Database domain version/snapshot policy; no remote URL or local file read",
          });
        } else if (value && typeof value === "object")
          for (const [key, item] of Object.entries(value))
            inspect(item, field ? field + "." + key : key);
      };
      inspect(JSON.parse(row.row), "");
    }
  }
  return result.sort((a, b) => a.key.localeCompare(b.key));
}
