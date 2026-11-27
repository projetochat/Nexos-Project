import { describe, it, expect, vi } from "vitest";
import {
  assertOwnChatPreferences,
  parseChatDepartmentPreferences,
  ownChatPreferenceOptions,
} from "./chat-department-preferences";
const c = "00000000-0000-4000-8000-000000000001",
  d = "00000000-0000-4000-8000-000000000002";
const current = {
  userId: "user",
  tenantId: "tenant",
  membershipId: "member",
  roleKey: "custom",
} as never;
describe("Individual department preference boundary", () => {
  it("denies portal and delegated sessions", () => {
    for (const field of ["portalAccessId", "impersonationSessionId", "parentSessionId"])
      expect(() => assertOwnChatPreferences({ ...current, [field]: "other" })).toThrow();
  });
  it("validates unique selections and refuses extra identity fields", () => {
    expect(
      parseChatDepartmentPreferences({ preferences: [{ connectionId: c, departmentId: d }] }),
    ).toEqual([{ connectionId: c, departmentId: d }]);
    for (const body of [
      {
        preferences: [
          { connectionId: c, departmentId: d },
          { connectionId: c, departmentId: d },
        ],
      },
      { preferences: [], membershipId: "other" },
      { preferences: [{ connectionId: c, departmentId: d, tenantId: "other" }] },
    ])
      expect(() => parseChatDepartmentPreferences(body)).toThrow();
    expect(parseChatDepartmentPreferences({ preferences: [] })).toEqual([]);
  });
  it("accepts a legacy Atendimento identifier while preserving input validation", () => {
    const legacy = "00000000-0000-4000-8000-000000000002:atendimento";
    expect(
      parseChatDepartmentPreferences({ preferences: [{ connectionId: c, departmentId: legacy }] }),
    ).toEqual([{ connectionId: c, departmentId: legacy }]);
    for (const id of [null, {}, "", " ", "x\n", "x".repeat(201)])
      expect(() =>
        parseChatDepartmentPreferences({ preferences: [{ connectionId: c, departmentId: id }] }),
      ).toThrow();
    expect(() =>
      parseChatDepartmentPreferences({
        preferences: [
          { connectionId: c, departmentId: legacy },
          { connectionId: c, departmentId: d },
        ],
      }),
    ).toThrow();
  });
  it("ignores stale or forbidden favorites and rereads the current tenant membership role", async () => {
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: "member" }]),
      tenantMembership: {
        findFirstOrThrow: vi.fn().mockResolvedValue({
          role: {
            key: "custom",
            metadata: {
              controlDepartmentsByInstance: true,
              chatScopes: [{ connectionId: c, departmentIds: [d] }],
            },
          },
        }),
      },
      messagingConnection: { findMany: vi.fn().mockResolvedValue([{ id: c, name: "Instance" }]) },
      department: {
        findMany: vi.fn().mockResolvedValue([
          { id: d, name: "Allowed" },
          { id: "forbidden", name: "Forbidden" },
        ]),
      },
      membershipChatDepartmentPreference: {
        findMany: vi.fn().mockResolvedValue([{ connectionId: c, departmentId: "forbidden" }]),
      },
    } as never;
    expect(await ownChatPreferenceOptions(tx, current)).toEqual([
      {
        id: c,
        name: "Instance",
        departments: [{ id: d, name: "Allowed" }],
        favoriteDepartmentId: null,
      },
    ]);
    expect(tx.tenantMembership.findFirstOrThrow).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "member", tenantId: "tenant", userId: "user" } }),
    );
    expect(tx.membershipChatDepartmentPreference.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenantId: "tenant", membershipId: "member" } }),
    );
  });
});
