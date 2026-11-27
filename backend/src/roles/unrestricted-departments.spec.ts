import { describe, it, expect, vi } from "vitest";
import { RolesController } from "./roles.controller";
import { roleChatScopes } from "../auth/connection-access";

describe("unrestricted department delegation", () => {
  const requested = {
    controlDepartmentsByInstance: false,
    chatScopes: [{ connectionId: "allowed", departmentIds: [] }],
  };
  function controller() {
    return new RolesController({
      department: { count: vi.fn().mockResolvedValue(0) },
      messagingConnection: { count: vi.fn().mockResolvedValue(1) },
    } as never);
  }
  it("rejects a restricted editor disabling department control", async () => {
    const actor = {
      roleKey: "custom",
      chatScopes: [{ connectionId: "allowed", departmentIds: ["sales"] }],
    };
    await expect((controller() as never).assertChatScopes(requested, {}, actor)).rejects.toThrow(
      "acesso irrestrito",
    );
  });
  it("allows an unrestricted editor within the same instance", async () => {
    const actor = {
      roleKey: "custom",
      chatScopes: roleChatScopes({ key: "custom", metadata: requested }),
    };
    await expect(
      (controller() as never).assertChatScopes(requested, {}, actor),
    ).resolves.toBeUndefined();
  });
  it("rejects granting another instance even with unrestricted departments", async () => {
    const actor = {
      roleKey: "custom",
      chatScopes: roleChatScopes({
        key: "custom",
        metadata: { ...requested, chatScopes: [{ connectionId: "different", departmentIds: [] }] },
      }),
    };
    await expect((controller() as never).assertChatScopes(requested, {}, actor)).rejects.toThrow(
      "acesso irrestrito",
    );
  });
});
