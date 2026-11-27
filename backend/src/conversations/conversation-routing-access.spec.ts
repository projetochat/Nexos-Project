import { describe, it, expect, vi } from "vitest";
import {
  assertRoutingAssignmentAccess,
  routingStateAllowsOperator,
  type ConversationRoutingAccessState,
} from "./conversation-routing-access";
const state: ConversationRoutingAccessState = {
  preferredMembershipId: "owner",
  substituteMembershipId: "cover",
  reason: "substitution",
  preservePreferredSignature: true,
  coverageEndsAt: new Date(100),
};
describe("exclusive conversation routing access", () => {
  it("allows only substitute during vacation", () => {
    expect(routingStateAllowsOperator(state, "cover", "cover", new Date(90))).toBe(true);
    expect(routingStateAllowsOperator(state, "owner", "cover", new Date(90))).toBe(false);
    expect(routingStateAllowsOperator(state, "other", "cover", new Date(90))).toBe(false);
  });
  it("keeps both operators after vacation without changing assignment", () => {
    expect(routingStateAllowsOperator(state, "cover", "cover", new Date(110))).toBe(true);
    expect(routingStateAllowsOperator(state, "owner", "cover", new Date(110))).toBe(true);
  });
  it("does not extend administrative intervention to other operators", () => {
    const overridden = { ...state, reason: "admin-override" };
    expect(routingStateAllowsOperator(overridden, "admin", "admin")).toBe(true);
    expect(routingStateAllowsOperator(overridden, "owner", "admin")).toBe(false);
  });
  it("preserves existing non-exclusive conversations", () => {
    expect(routingStateAllowsOperator(null, "any", "owner")).toBe(true);
  });
  it("restricts preference to its holder", () => {
    expect(routingStateAllowsOperator({ ...state, reason: "preferred" }, "owner", "owner")).toBe(
      true,
    );
    expect(routingStateAllowsOperator({ ...state, reason: "preferred" }, "cover", "owner")).toBe(
      false,
    );
  });
});

// Configuration changes affect unstarted/unassigned conversations, preserving an existing operator.
describe("routing preference when starting an existing conversation", () => {
  const conversation = {
    id: "conversation",
    tenantId: "tenant",
    contactId: "contact",
    protocol: null,
    assignedMembershipId: null,
  };
  it("rejects starting for another operator even when actor is administrator without justification", async () => {
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          { preferredMembershipId: "owner", allowVacationSubstitution: false },
        ])
        .mockResolvedValueOnce([]),
    };
    await expect(
      assertRoutingAssignmentAccess(tx as never, conversation, "other", {
        membershipId: "other",
        roleKey: "tenant_admin",
      }),
    ).rejects.toThrow("justificativa");
  });
  it("allows the preferred operator to start and captures the preference", async () => {
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          { preferredMembershipId: "owner", allowVacationSubstitution: false },
        ])
        .mockResolvedValueOnce([]),
    };
    const result = await assertRoutingAssignmentAccess(tx as never, conversation, "owner", {
      membershipId: "owner",
      roleKey: "attendant",
    });
    expect(result).toMatchObject({
      override: false,
      state: { preferredMembershipId: "owner", reason: "preferred" },
    });
  });
  it("preserves a conversation already started and assigned before preference changed", async () => {
    const tx = { $queryRaw: vi.fn().mockResolvedValueOnce([]) };
    await expect(
      assertRoutingAssignmentAccess(
        tx as never,
        { ...conversation, protocol: "2026.001", assignedMembershipId: "original" },
        "original",
        { membershipId: "original", roleKey: "attendant" },
      ),
    ).resolves.toEqual({ state: null, override: false });
    expect(tx.$queryRaw).toHaveBeenCalledOnce();
  });
});
