import { describe, it, expect } from "vitest";
import {
  roleChatScopes,
  roleChatDepartmentIds,
  roleConnectionIds,
  conversationChatScopeAccess,
  roleControlsDepartmentsByInstance,
  departmentForConnectionAccess,
  departmentIdAccess,
} from "./connection-access";
const scopes = [
  { connectionId: "first", departmentIds: ["sales"], favoriteDepartmentId: "sales" },
  { connectionId: "second", departmentIds: ["support"], favoriteDepartmentId: null },
];
describe("department instance policy", () => {
  it("allows a newly created department without granting another instance", () => {
    const role = {
      key: "custom",
      metadata: {
        controlDepartmentsByInstance: false,
        chatScopes: scopes,
        departmentIds: ["obsolete"],
      },
    };
    const actor = {
      roleKey: "custom",
      chatScopes: roleChatScopes(role),
      chatDepartmentIds: roleChatDepartmentIds(role),
      connectionIds: roleConnectionIds(role),
    };
    expect(departmentForConnectionAccess(actor, "first")).toEqual({});
    expect(departmentIdAccess(actor)).toEqual({});
    expect(departmentForConnectionAccess(actor, "foreign")).toEqual({ id: { in: [] } });
  });
  it("does not accept a client supplied wildcard for a controlled role", () => {
    expect(
      roleChatScopes({
        key: "custom",
        metadata: {
          controlDepartmentsByInstance: true,
          chatScopes: [{ connectionId: "first", departmentIds: ["sales"], allDepartments: true }],
        },
      }),
    ).toEqual([{ connectionId: "first", departmentIds: ["sales"], favoriteDepartmentId: null }]);
  });

  it("preserves restricted legacy profiles until explicit migration", () => {
    const role = { key: "custom", metadata: { chatScopes: scopes } };
    expect(roleControlsDepartmentsByInstance(role)).toBe(true);
    expect(roleChatScopes(role).map((x) => x.departmentIds)).toEqual([["sales"], ["support"]]);
    expect(roleChatScopes(role).every((x) => x.favoriteDepartmentId === null)).toBe(true);
  });
  it("allows every department only within authorized instances when control is off", () => {
    const role = {
      key: "custom",
      metadata: {
        controlDepartmentsByInstance: false,
        chatScopes: scopes,
        departmentIds: ["sales"],
      },
    };
    expect(roleConnectionIds(role)).toEqual(["first", "second"]);
    expect(roleChatDepartmentIds(role)).toBeNull();
    expect(
      roleChatScopes(role).every((x) => x.allDepartments && x.departmentIds.length === 0),
    ).toBe(true);
    expect(
      conversationChatScopeAccess({ roleKey: "custom", chatScopes: roleChatScopes(role) }),
    ).toEqual({ OR: [{ connectionId: { in: ["first"] } }, { connectionId: { in: ["second"] } }] });
  });
  it("never grants a missing instance, empty scope, or administrator favorite", () => {
    expect(
      roleChatScopes({
        key: "custom",
        metadata: {
          controlDepartmentsByInstance: false,
          chatScopes: [],
          connectionIds: ["forged"],
          departmentIds: ["sales"],
        },
      }),
    ).toEqual([]);
    expect(conversationChatScopeAccess({ roleKey: "custom", chatScopes: [] })).toEqual({
      id: { in: [] },
    });
    expect(roleChatScopes({ key: "tenant_admin", metadata: { chatScopes: scopes } })).toEqual([]);
  });
});
