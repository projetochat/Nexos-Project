import type { Prisma } from "../generated/prisma";
import { describe, it, expect, vi } from "vitest";
vi.mock("../platform/chat-routing-membership-access.participant", () => ({
  licensedChatRoutingMembers: vi.fn(async () => new Set(["a", "b"])),
}));
vi.mock("../platform/product-connection-license.service", () => ({
  assertProductConnectionUse: vi.fn(async () => undefined),
}));
vi.mock("../common/protocol-numbering", () => ({
  nextProtocol: vi.fn(async () => ({ protocol: "2026.001" })),
}));
import { applyConversationRouting } from "./conversation-routing-runtime";
function fixture(
  options: {
    preferred?: string;
    assigned?: string | null;
    protocol?: string | null;
    policy?: boolean;
    activeDepartment?: boolean;
    auditFailure?: boolean;
    vacation?: boolean;
  } = {},
) {
  const conversation = {
    id: "c",
    contactId: "contact",
    departmentId: "d",
    connectionId: "connection",
    assignedMembershipId: options.assigned ?? null,
    protocol: options.protocol ?? null,
    status: "ABERTA",
  };
  const writes: Prisma.Sql[] = [];
  const tx = {
    $queryRaw: vi.fn(async (sql: Prisma.Sql) => {
      const text = sql.text as string;
      if (text.startsWith('SELECT id,"contactId"')) return [conversation];
      if (text.startsWith('SELECT "preferredMembershipId"'))
        return options.preferred
          ? [{ preferredMembershipId: options.preferred, allowVacationSubstitution: true }]
          : [];
      if (text.startsWith("SELECT d.id"))
        return [{ id: "d", active: options.activeDepartment !== false, connected: true }];
      if (text.startsWith("SELECT mode,"))
        return options.policy === false
          ? []
          : [{ mode: "sequential", onlineOnly: true, cursorMembershipId: null }];
      if (text.startsWith('SELECT "membershipId" FROM department_routing_participants'))
        return [{ membershipId: "a" }, { membershipId: "b" }];
      if (text.startsWith('SELECT "membershipId","startsAt"'))
        return options.vacation
          ? [
              {
                membershipId: "a",
                startsAt: new Date(10),
                endsAt: new Date(1000),
                substituteMembershipId: "b",
                redirectNewConversations: true,
                preservePreferredSignature: true,
              },
            ]
          : [];
      return [];
    }),
    $executeRaw: vi.fn(async (sql: Prisma.Sql) => {
      writes.push(sql);
      if (options.auditFailure && sql.text.includes("conversation_routing_history"))
        throw new Error("AUDIT_FAILED");
      return 1;
    }),
    contact: { findFirst: vi.fn(async () => ({ id: "contact" })) },
    messagingConnection: { findFirst: vi.fn(async () => ({ id: "connection" })) },
    tenantMembership: {
      findMany: vi.fn(async () =>
        ["a", "b"].map((id) => ({
          id,
          role: { key: "tenant_admin", active: true, permissions: [] },
          departments: [{ departmentId: "d" }],
        })),
      ),
    },
    conversation: {
      groupBy: vi.fn(async () => []),
      update: vi.fn(
        async ({
          data,
        }: Parameters<
          Parameters<typeof applyConversationRouting>[0]["conversation"]["update"]
        >[0]) => ({ ...conversation, ...data }),
      ),
    },
  };
  return { tx: tx as typeof tx & Parameters<typeof applyConversationRouting>[0], writes };
}
const online = async () => new Set(["a", "b"]);
describe("operational routing transaction", () => {
  it("leaves started assigned conversations untouched", async () => {
    const f = fixture({ assigned: "a", protocol: "2026.001" });
    expect(await applyConversationRouting(f.tx, "t", "c", online)).toBeNull();
    expect(f.tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(f.tx.conversation.update).not.toHaveBeenCalled();
  });
  it("keeps legacy free handling when no saved rules exist", async () => {
    const f = fixture({ policy: false });
    expect(await applyConversationRouting(f.tx, "t", "c", online)).toBeNull();
    expect(f.tx.conversation.update).not.toHaveBeenCalled();
  });
  it("updates cursor, assignment and system audit together", async () => {
    const f = fixture();
    const result = await applyConversationRouting(f.tx, "t", "c", online);
    expect(result).toMatchObject({
      assignedMembershipId: "a",
      protocol: "2026.001",
      status: "EM_ANDAMENTO",
    });
    expect(f.writes.some((sql) => sql.text.startsWith("UPDATE department_routing_policies"))).toBe(
      true,
    );
    expect(f.writes.at(-1).text).toContain("'system'");
  });
  it("does not assign an inactive department", async () => {
    const f = fixture({ activeDepartment: false });
    expect(await applyConversationRouting(f.tx, "t", "c", online)).toMatchObject({
      assignedMembershipId: null,
    });
    expect(f.writes.some((sql) => sql.text.startsWith("UPDATE department_routing_policies"))).toBe(
      false,
    );
  });
  it("reserves an offline preference without consuming round robin", async () => {
    const f = fixture({ preferred: "a" });
    expect(
      await applyConversationRouting(f.tx, "t", "c", async () => new Set(["b"])),
    ).toMatchObject({ assignedMembershipId: null });
    expect(f.writes.some((sql) => sql.text.startsWith("UPDATE department_routing_policies"))).toBe(
      false,
    );
    expect(
      f.writes
        .at(-1)
        .values.some(
          (value: unknown) => typeof value === "string" && value.includes("waiting-preferred"),
        ),
    ).toBe(true);
  });
  it("records substitute separately from the preferred public signature", async () => {
    const f = fixture({ preferred: "a", vacation: true });
    expect(await applyConversationRouting(f.tx, "t", "c", online, new Date(100))).toMatchObject({
      assignedMembershipId: "b",
    });
    expect(
      f.writes
        .at(-1)
        .values.some(
          (value: unknown) => typeof value === "string" && value.includes('"signatureId":"a"'),
        ),
    ).toBe(true);
  });
  it("propagates audit failure to roll back the owning transaction", async () => {
    const f = fixture({ auditFailure: true });
    await expect(applyConversationRouting(f.tx, "t", "c", online)).rejects.toThrow("AUDIT_FAILED");
  });
});
