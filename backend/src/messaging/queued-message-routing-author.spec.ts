import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("../platform/chat-routing-membership-access.participant", () => ({
  licensedChatRoutingMembers: vi.fn(),
}));
import { licensedChatRoutingMembers } from "../platform/chat-routing-membership-access.participant";
import { assertQueuedMessageRoutingAuthor } from "./queued-message-routing-author";
const input = {
  tenantId: "tenant",
  conversationId: "conversation",
  connectionId: "connection",
  membershipId: "operator",
};
function fixture(
  options: {
    missing?: boolean;
    permission?: boolean;
    department?: string;
    state?: unknown;
    closed?: boolean;
    assigned?: string;
  } = {},
) {
  const tx = {
    tenantMembership: {
      findFirst: vi.fn().mockResolvedValue(
        options.missing
          ? null
          : {
              id: "operator",
              userId: "user",
              role: {
                key: "agent",
                active: true,
                permissions:
                  options.permission === false ? [] : [{ permissionId: "messages.send" }],
                metadata: {
                  chatScopes: [
                    { connectionId: "connection", departmentIds: ["allowed-department"] },
                  ],
                },
              },
            },
      ),
    },
    conversation: {
      findFirst: vi.fn().mockResolvedValue({
        connectionId: "connection",
        departmentId: options.department ?? "allowed-department",
      }),
    },
    $queryRaw: vi.fn().mockImplementation(async (sql) => {
      const text = sql.strings.join("?");
      if (text.startsWith('SELECT "roleId"')) return [{ roleId: "role" }];
      if (text.startsWith('SELECT "assignedMembershipId"'))
        return [
          {
            assignedMembershipId: options.assigned ?? "operator",
            status: options.closed ? "FECHADA" : "EM_ANDAMENTO",
            conversationType: "DIRECT",
          },
        ];
      if (text.startsWith('SELECT "preferredMembershipId"'))
        return options.state ? [options.state] : [];
      return [];
    }),
  };
  return tx;
}
beforeEach(() =>
  vi
    .mocked(licensedChatRoutingMembers)
    .mockReset()
    .mockResolvedValue(new Set(["operator"])),
);
describe("queued human message delivery admission", () => {
  it("revalidates active membership, user, role and current tenant before delivery", async () => {
    const tx = fixture();
    await expect(assertQueuedMessageRoutingAuthor(tx as never, input)).resolves.toBeUndefined();
    expect(tx.tenantMembership.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: "tenant",
          id: "operator",
          status: "ACTIVE",
          user: { status: "ACTIVE" },
          role: { active: true },
        },
      }),
    );
  });
  it("locks registry, tenant, user, membership and role in order before admission", async () => {
    const tx = fixture();
    await assertQueuedMessageRoutingAuthor(tx as never, input);
    const queries = tx.$queryRaw.mock.calls.map(([sql]) => sql.strings.join("?"));
    expect(queries.slice(0, 5)).toEqual([
      expect.stringContaining("pg_advisory_xact_lock_shared"),
      expect.stringContaining("FROM tenants"),
      expect.stringContaining("FROM users"),
      expect.stringContaining("FROM tenant_memberships"),
      expect.stringContaining("FROM roles"),
    ]);
  });
  it("rejects revoked membership before routing or provider work", async () => {
    const tx = fixture({ missing: true });
    await expect(assertQueuedMessageRoutingAuthor(tx as never, input)).rejects.toThrow(
      "autorização",
    );
    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
  });
  it("rejects removed send permission", async () => {
    await expect(
      assertQueuedMessageRoutingAuthor(fixture({ permission: false }) as never, input),
    ).rejects.toThrow("autorização");
  });
  it("rejects a removed Chat seat", async () => {
    vi.mocked(licensedChatRoutingMembers).mockResolvedValueOnce(new Set());
    await expect(assertQueuedMessageRoutingAuthor(fixture() as never, input)).rejects.toThrow(
      "autorização",
    );
  });
  it("revalidates the current department after a transfer", async () => {
    await expect(
      assertQueuedMessageRoutingAuthor(fixture({ department: "outside" }) as never, input),
    ).rejects.toThrow("autorização");
  });
  it("rejects an old author after administrative reassignment", async () => {
    await expect(
      assertQueuedMessageRoutingAuthor(
        fixture({
          assigned: "new-assignee",
          state: {
            reason: "admin-override",
            preferredMembershipId: "preferred",
            substituteMembershipId: "operator",
          },
        }) as never,
        input,
      ),
    ).rejects.toThrow("reservada");
  });
  it("does not send queued messages after conversation closure", async () => {
    await expect(
      assertQueuedMessageRoutingAuthor(fixture({ closed: true }) as never, input),
    ).rejects.toThrow("indisponível");
  });
});
