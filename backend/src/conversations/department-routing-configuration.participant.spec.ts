import { describe, expect, it, vi } from "vitest";
import { saveDepartmentRoutingConfiguration } from "./department-routing-configuration.participant";
function fixture(
  options: {
    version?: number;
    members?: { id: string; active: boolean }[];
    department?: boolean;
    actor?: boolean;
    historyFailure?: boolean;
  } = {},
) {
  const calls: string[] = [];
  const query = vi.fn(async (sql: import("../generated/prisma").Prisma.Sql) => {
    calls.push(sql.text);
    if (sql.text.includes("FROM departments "))
      return options.department === false ? [] : [{ id: "d", active: true }];
    if (sql.text.includes("SELECT m.id FROM tenant_memberships m JOIN users"))
      return options.actor === false ? [] : [{ id: "operator" }];
    if (sql.text.includes("SELECT mode,"))
      return options.version === undefined
        ? []
        : [{ mode: "free", onlineOnly: false, version: options.version }];
    if (sql.text.includes("SELECT m.id,"))
      return (
        options.members ?? [
          { id: "a", active: true },
          { id: "b", active: true },
        ]
      );
    if (sql.text.includes("SELECT id FROM department_memberships"))
      return [{ id: "da" }, { id: "db" }];
    return [];
  });
  const write = vi.fn(async (sql: import("../generated/prisma").Prisma.Sql) => {
    calls.push(sql.text);
    if (options.historyFailure && sql.text.includes("INSERT INTO conversation_routing_history"))
      throw new Error("AUDIT_FAILED");
    return 1;
  });
  return {
    tx: { $queryRaw: query, $executeRaw: write } as Parameters<
      typeof saveDepartmentRoutingConfiguration
    >[0],
    query,
    write,
    calls,
  };
}
const input = {
  mode: "sequential" as const,
  onlineOnly: true,
  participantIds: ["b", "a"],
  version: 0,
};
describe("department routing transaction participant", () => {
  it("locks department before reading policy and writes audit in the joined transaction", async () => {
    const f = fixture();
    const result = await saveDepartmentRoutingConfiguration(f.tx, "t", "d", "operator", input);
    expect(result).toEqual({ ...input, version: 1 });
    expect(f.calls[0]).toContain("FROM tenants");
    expect(f.calls[0]).toContain("FOR SHARE");
    expect(f.calls[1]).toContain("FOR UPDATE");
    expect(f.calls.at(-1)).toContain("INSERT INTO conversation_routing_history");
    expect(
      f.write.mock.calls.filter(([sql]) =>
        sql.text.includes("INSERT INTO department_routing_participants"),
      ),
    ).toHaveLength(2);
    for (const [sql] of f.query.mock.calls) expect(sql.values).toContain("t");
  });
  it("rejects stale version before any write", async () => {
    const f = fixture({ version: 2 });
    await expect(
      saveDepartmentRoutingConfiguration(f.tx, "t", "d", "operator", input),
    ).rejects.toThrow("outro usuário");
    expect(f.write).not.toHaveBeenCalled();
  });
  it.each([{ department: false }, { actor: false }, { members: [{ id: "a", active: false }] }])(
    "rejects missing tenant target or revoked participants",
    async (options) => {
      const f = fixture(options);
      await expect(
        saveDepartmentRoutingConfiguration(f.tx, "t", "d", "operator", input),
      ).rejects.toThrow();
      expect(f.write).not.toHaveBeenCalled();
    },
  );
  it("does not swallow history failure or commit independently", async () => {
    const f = fixture({ historyFailure: true });
    await expect(
      saveDepartmentRoutingConfiguration(f.tx, "t", "d", "operator", input),
    ).rejects.toThrow("AUDIT_FAILED");
  });
});
