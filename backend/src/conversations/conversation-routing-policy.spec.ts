import { describe, it, expect } from "vitest";
import {
  decideConversationRouting,
  coverageConversationOperators,
  type RoutingInput,
  type RoutingMember,
} from "./conversation-routing-policy";
const members: RoutingMember[] = [
  { id: "a", tenantId: "tenant", eligible: true, online: true, activeCount: 3 },
  { id: "b", tenantId: "tenant", eligible: true, online: true, activeCount: 1 },
];
const input = (patch: Partial<RoutingInput> = {}): RoutingInput => ({
  tenantId: "tenant",
  now: 100,
  mode: "sequential",
  onlineOnly: true,
  participants: ["a", "b"],
  cursor: null,
  members,
  preferredId: null,
  allowSubstitution: true,
  ...patch,
});
describe("conversation routing approved rules", () => {
  it("advances sequentially and selects minimum workload independently", () => {
    expect(decideConversationRouting(input()).assigneeId).toBe("a");
    expect(decideConversationRouting(input({ cursor: "a" })).assigneeId).toBe("b");
    expect(decideConversationRouting(input({ mode: "availability" })).assigneeId).toBe("b");
  });
  it("does not override an already started assigned conversation", () => {
    expect(
      decideConversationRouting(
        input({ preferredId: "b", current: { started: true, assignedId: "a" } }),
      ),
    ).toMatchObject({ assigneeId: "a", reason: "preserved" });
  });
  it.each([
    { started: false, assignedId: "a" },
    { started: true, assignedId: null },
  ])("applies preference to an unstarted or unassigned conversation", (current) => {
    expect(decideConversationRouting(input({ preferredId: "b", current })).assigneeId).toBe("b");
  });
  it("keeps an offline preferred contact waiting without using the department cursor", () => {
    expect(
      decideConversationRouting(
        input({
          preferredId: "a",
          cursor: "b",
          members: [{ ...members[0], online: false }, members[1]],
        }),
      ),
    ).toMatchObject({ assigneeId: null, reason: "waiting-preferred", nextCursor: "b" });
  });
  it("uses valid vacation coverage and records the public signature separately", () => {
    const vacation = {
      start: 90,
      end: 110,
      substituteId: "b",
      redirect: true,
      preserveSignature: true,
    };
    expect(
      decideConversationRouting(
        input({ preferredId: "a", members: [{ ...members[0], vacation }, members[1]] }),
      ),
    ).toMatchObject({ assigneeId: "b", signatureId: "a", reason: "substitution" });
  });
  it("does not fall through when coverage is disabled, cyclic or outside tenant", () => {
    const vacation = {
      start: 90,
      end: 110,
      substituteId: "b",
      redirect: true,
      preserveSignature: true,
    };
    for (const patch of [
      { allowSubstitution: false },
      {
        members: [
          { ...members[0], vacation },
          { ...members[1], tenantId: "other" },
        ],
      },
      {
        members: [
          { ...members[0], vacation },
          { ...members[1], vacation: { ...vacation, substituteId: "a" } },
        ],
      },
    ])
      expect(
        decideConversationRouting(
          input({ preferredId: "a", members: [{ ...members[0], vacation }, members[1]], ...patch }),
        ).reason,
      ).toBe("waiting-preferred");
  });
  it("excludes revoked, foreign, offline and vacation participants", () => {
    expect(
      decideConversationRouting(
        input({
          members: [
            { ...members[0], eligible: false },
            { ...members[1], tenantId: "other" },
          ],
        }),
      ).assigneeId,
    ).toBeNull();
    expect(
      decideConversationRouting(input({ members: members.map((m) => ({ ...m, online: false })) }))
        .assigneeId,
    ).toBeNull();
  });
  it("keeps both conversation operators after vacation but respects revocation and closure", () => {
    const args = {
      tenantId: "tenant",
      reason: "substitution",
      closed: false,
      preferredId: "a",
      substituteId: "b",
      members,
    };
    expect(coverageConversationOperators(args)).toEqual(["a", "b"]);
    expect(
      coverageConversationOperators({
        ...args,
        members: [members[0], { ...members[1], eligible: false }],
      }),
    ).toEqual(["a"]);
    expect(coverageConversationOperators({ ...args, closed: true })).toEqual([]);
    expect(coverageConversationOperators({ ...args, reason: "unknown" })).toEqual([]);
    expect(coverageConversationOperators({ ...args, substituteId: "a" })).toEqual([]);
  });
});
