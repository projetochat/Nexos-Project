import { describe, it, expect, vi } from "vitest";
import { foldedSearchWhere } from "./search-where";
import { normalizeSearchText, matchesSearch } from "./search-text";
describe("search normalization", () => {
  it.each([
    ["FLÁVIO · CORPORATIVO", "flavio corporativo"],
    ["João-Silva", "joao.silva"],
    ["(62) 99999-1234", "62999991234"],
    ["ação", "ACAO"],
  ])("matches %s", (value, q) => expect(matchesSearch(value, q)).toBe(true));
  it("treats symbols-only input as empty", () => expect(normalizeSearchText(" * % _ ")).toBe(""));
  it("preserves Unicode letters and numbers", () =>
    expect(normalizeSearchText("東京-42")).toBe("東京42"));
});
describe("scoped folded SQL search", () => {
  const db = () => ({ $queryRaw: vi.fn().mockResolvedValue([{ id: "found" }]) });
  it("extends search before pagination, preserving tenant and access predicates", async () => {
    const p = db(),
      original = {
        tenantId: "tenant-a",
        AND: [{ connectionId: "allowed" }],
        OR: [{ contact: { name: { contains: "flavio", mode: "insensitive" } } }],
      };
    const result = await foldedSearchWhere(
      p as never,
      "Conversation",
      { tenantId: "tenant-a" },
      original,
    );
    expect(result.tenantId).toBe("tenant-a");
    expect(result.AND).toEqual([{ connectionId: "allowed" }]);
    expect(result.OR).toContainEqual({ id: { in: ["found"] } });
    const sql = p.$queryRaw.mock.calls[0][0] as { sql: string; values: unknown[] };
    expect(sql.sql).toContain('LEFT JOIN "contacts"');
    expect(sql.values).toContain("tenant-a");
    expect(sql.values).toContain("flavio");
  });
  it("never interpolates the search into SQL", async () => {
    const p = db();
    await foldedSearchWhere(
      p as never,
      "Contact",
      { tenantId: "a" },
      { OR: [{ name: { contains: "x' OR 1=1--" } }] },
    );
    const sql = p.$queryRaw.mock.calls[0][0] as { sql: string; values: unknown[] };
    expect(sql.sql).not.toContain("1=1");
    expect(sql.values).toContain("xor11");
  });
  it("ignores empty normalized search and preserves remaining filters", async () => {
    const p = db();
    expect(
      await foldedSearchWhere(
        p as never,
        "Contact",
        { tenantId: "a" },
        { active: true, OR: [{ name: { contains: "%_*" } }] },
      ),
    ).toEqual({ active: true });
    expect(p.$queryRaw).not.toHaveBeenCalled();
  });
  it("supports inverse relation search", async () => {
    const p = db();
    await foldedSearchWhere(
      p as never,
      "Conversation",
      { tenantId: "a" },
      { OR: [{ participants: { some: { displayName: { contains: "José" } } } }] },
    );
    expect((p.$queryRaw.mock.calls[0][0] as { sql: string; values: unknown[] }).values).toContain(
      "jose",
    );
  });
  it("rejects unknown identifiers", async () => {
    const p = db();
    await expect(
      foldedSearchWhere(
        p as never,
        "Contact",
        { tenantId: "a" },
        { OR: [{ unsafeField: { contains: "a" } }] },
      ),
    ).rejects.toThrow("SEARCH_FIELD_INVALID");
  });
});
it("preserves siblings of a search branch and AND between two search fields", async () => {
  const p = { $queryRaw: vi.fn().mockResolvedValue([{ id: "found" }]) };
  const result = await foldedSearchWhere(
    p as never,
    "Conversation",
    { tenantId: "a" },
    {
      OR: [
        { assignedMembershipId: null, assignedMembershipNameSnapshot: { contains: "Jose" } },
        { protocol: { contains: "2026" }, groupName: { contains: "Grupo" } },
      ],
    },
  );
  expect(result.OR[0].assignedMembershipId).toBeNull();
  expect(result.OR[0].AND).toHaveLength(1);
  expect(result.OR[1].AND).toHaveLength(2);
  expect(result.OR).toHaveLength(2);
});
it("does not remove a non-search OR branch for symbols-only input", async () => {
  const p = { $queryRaw: vi.fn() };
  const result = await foldedSearchWhere(
    p as never,
    "Contact",
    { tenantId: "a" },
    { OR: [{ active: true }, { name: { contains: "%*" } }] },
  );
  expect(result.OR).toEqual([{ active: true }]);
  expect(p.$queryRaw).not.toHaveBeenCalled();
});
it("does not leave an empty document contains branch matching everything", async () => {
  const p = { $queryRaw: vi.fn().mockResolvedValue([{ id: "found" }]) };
  const result = await foldedSearchWhere(
    p as never,
    "Customer",
    { tenantId: "a" },
    { OR: [{ name: { contains: "Flávio" } }, { document: { contains: "" } }] },
  );
  expect(result.OR).toEqual([{ name: { contains: "Flávio" } }, { id: { in: ["found"] } }]);
});
