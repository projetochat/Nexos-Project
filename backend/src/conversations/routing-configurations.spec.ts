import type { Prisma } from "../generated/prisma";
import { describe, expect, it, vi } from "vitest";
import { saveContactRoutingConfiguration } from "./contact-routing-configuration.participant";
import { saveMembershipVacationConfiguration } from "./membership-vacation-configuration.participant";
const vacation = {
  enabled: true,
  startsAt: new Date(10000),
  endsAt: new Date(20000),
  substituteMembershipId: "b",
  redirectNewConversations: true,
  preservePreferredSignature: true,
  version: 0,
};
function fixture(
  options: {
    previous?: unknown;
    denied?: boolean;
    overlaps?: boolean;
    auditFailure?: boolean;
    actorDenied?: boolean;
  } = {},
) {
  const writes: Prisma.Sql[] = [];
  const tx = {
    $queryRaw: vi.fn(async (sql: Prisma.Sql) => {
      const text = sql.text as string;
      if (text.trim().endsWith("FOR SHARE OF m,u"))
        return options.actorDenied ? [] : [{ id: "actor" }];
      if (text.includes("FROM contacts ")) return [{ id: "c" }];
      if (text.includes("FROM tenants ")) return [{ id: "t" }];
      if (text.includes("FROM tenant_memberships WHERE")) return [{ id: "a" }];
      if (text.includes("FROM tenant_memberships m JOIN users"))
        return options.denied
          ? []
          : [
              { id: "a", active: true },
              { id: "b", active: true },
            ];
      if (text.includes('SELECT "preferredMembershipId"') || text.includes("SELECT enabled,"))
        return options.previous ? [options.previous] : [];
      if (text.includes("FROM membership_vacation_plans WHERE"))
        return options.overlaps ? [{ membershipId: "b" }] : [];
      return [];
    }),
    $executeRaw: vi.fn(async (sql: Prisma.Sql) => {
      writes.push(sql);
      if (options.auditFailure && sql.text.includes("INSERT INTO conversation_routing_history"))
        throw new Error("AUDIT_FAILED");
      return 1;
    }),
  };
  return { tx: tx as typeof tx & Parameters<typeof saveContactRoutingConfiguration>[0], writes };
}
describe("contact routing configuration", () => {
  it("rejects a revoked actor before writes", async () => {
    const f = fixture({ actorDenied: true });
    await expect(
      saveContactRoutingConfiguration(f.tx, "t", "c", "actor", {
        preferredMembershipId: "a",
        allowVacationSubstitution: false,
        version: 0,
      }),
    ).rejects.toThrow("operador inativo");
    expect(f.writes).toHaveLength(0);
  });
  it("persists clear as a versioned tombstone", async () => {
    const f = fixture({
      previous: { preferredMembershipId: "a", allowVacationSubstitution: true, version: 2 },
    });
    const result = await saveContactRoutingConfiguration(f.tx, "t", "c", "actor", {
      preferredMembershipId: null,
      allowVacationSubstitution: true,
      version: 2,
    });
    expect(result).toEqual({
      preferredMembershipId: null,
      allowVacationSubstitution: false,
      version: 3,
    });
    expect(f.writes.some((sql) => sql.text.startsWith("DELETE"))).toBe(false);
    expect(f.writes.at(-1).text).toContain("conversation_routing_history");
  });
  it("rejects stale config without writes", async () => {
    const f = fixture({ previous: { version: 2 } });
    await expect(
      saveContactRoutingConfiguration(f.tx, "t", "c", "actor", {
        preferredMembershipId: "a",
        allowVacationSubstitution: false,
        version: 0,
      }),
    ).rejects.toThrow("outro usuário");
    expect(f.writes).toHaveLength(0);
  });
  it("rejects a preferred operator without active tenant access", async () => {
    const f = fixture({ denied: true });
    await expect(
      saveContactRoutingConfiguration(f.tx, "t", "c", "actor", {
        preferredMembershipId: "foreign",
        allowVacationSubstitution: false,
        version: 0,
      }),
    ).rejects.toThrow("atendente ativo");
    expect(f.writes).toHaveLength(0);
  });
  it("propagates audit failure for transaction rollback", async () => {
    const f = fixture({ auditFailure: true });
    await expect(
      saveContactRoutingConfiguration(f.tx, "t", "c", "actor", {
        preferredMembershipId: "a",
        allowVacationSubstitution: false,
        version: 0,
      }),
    ).rejects.toThrow("AUDIT_FAILED");
  });
});
describe("vacation configuration", () => {
  it("derives forwarding from enabled coverage even when a legacy client sends false", async () => {
    const f = fixture();
    const result = await saveMembershipVacationConfiguration(f.tx, "t", "a", "actor", {
      ...vacation,
      redirectNewConversations: false,
    });
    expect(result).toMatchObject({
      enabled: true,
      substituteMembershipId: "b",
      redirectNewConversations: true,
    });
  });
  it("rejects a revoked actor before writes", async () => {
    const f = fixture({ actorDenied: true });
    await expect(
      saveMembershipVacationConfiguration(f.tx, "t", "a", "actor", vacation),
    ).rejects.toThrow("operador inativo");
    expect(f.writes).toHaveLength(0);
  });
  it("preserves public signature flag separately from operational substitute", async () => {
    const f = fixture();
    const result = await saveMembershipVacationConfiguration(f.tx, "t", "a", "actor", vacation);
    expect(result).toMatchObject({
      substituteMembershipId: "b",
      preservePreferredSignature: true,
      version: 1,
    });
    expect(f.writes.at(-1).text).toContain("conversation_routing_history");
  });
  it("rejects overlap with another vacation coverage", async () => {
    const f = fixture({ overlaps: true });
    await expect(
      saveMembershipVacationConfiguration(f.tx, "t", "a", "actor", vacation),
    ).rejects.toThrow("coincide");
    expect(f.writes).toHaveLength(0);
  });
  it("does not invent dates for a disabled new plan", async () => {
    const f = fixture();
    expect(
      await saveMembershipVacationConfiguration(f.tx, "t", "a", "actor", {
        ...vacation,
        enabled: false,
        startsAt: null,
        endsAt: null,
        substituteMembershipId: null,
      }),
    ).toMatchObject({ version: 0, enabled: false });
    expect(f.writes).toHaveLength(0);
  });
  it("preserves saved fields when disabling", async () => {
    const f = fixture({ previous: { ...vacation, version: 3 } });
    const result = await saveMembershipVacationConfiguration(f.tx, "t", "a", "actor", {
      ...vacation,
      enabled: false,
      startsAt: null,
      endsAt: null,
      version: 3,
    });
    expect(result).toMatchObject({
      enabled: false,
      version: 4,
      startsAt: vacation.startsAt,
      endsAt: vacation.endsAt,
      substituteMembershipId: "b",
    });
  });
  it("rejects revoked or foreign substitute", async () => {
    const f = fixture({ denied: true });
    await expect(
      saveMembershipVacationConfiguration(f.tx, "t", "a", "actor", vacation),
    ).rejects.toThrow("atendente ativo");
    expect(f.writes).toHaveLength(0);
  });
});
