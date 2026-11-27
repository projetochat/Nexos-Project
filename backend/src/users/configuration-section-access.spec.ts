import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import { UsersController } from "./users.controller";
import { ProtocolModule } from "../generated/prisma";
import { effectivePermissions } from "../auth/effective-permissions";
describe("configuration sections", () => {
  it("does not expand an existing common General grant", () => {
    expect(
      effectivePermissions({ key: "agent", permissions: [{ permissionId: "settings.manage" }] }),
    ).toEqual(["settings.manage"]);
  });
  it("keeps configuration grants explicit", () => {
    expect(
      effectivePermissions({ key: "agent", permissions: [{ permissionId: "chat.configure" }] }),
    ).toEqual(["chat.configure"]);
  });
  it("does not return protocol configurations to a General-only actor", async () => {
    const db = { tenantProtocolConfiguration: { findMany: vi.fn().mockResolvedValue([]) } };
    const controller = new UsersController(
      db as never,
      {
        getEntitlements: vi.fn().mockResolvedValue({ features: { chat: true, tickets: true } }),
      } as never,
    );
    expect(
      await controller.protocolSettings({
        tenantId: "tenant",
        permissions: ["settings.manage"],
      } as never),
    ).toEqual([]);
  });
  it("hides a disabled module even if its grant was saved", async () => {
    const db = { tenantProtocolConfiguration: { findMany: vi.fn().mockResolvedValue([]) } };
    const controller = new UsersController(
      db as never,
      {
        getEntitlements: vi.fn().mockResolvedValue({ features: { chat: false, tickets: false } }),
      } as never,
    );
    expect(
      await controller.protocolSettings({
        tenantId: "tenant",
        permissions: ["chat.configure", "tickets.configure"],
      } as never),
    ).toEqual([]);
  });
  it.each(["updateProtocolSettings", "restoreProtocolDefaults"] as const)(
    "rejects the other module before transaction: %s",
    async (method) => {
      const db = { $transaction: vi.fn() };
      const controller = new UsersController(db as never, {} as never);
      await expect(
        controller[method](
          { module: ProtocolModule.TICKET } as never,
          { permissions: ["chat.configure"] } as never,
        ),
      ).rejects.toThrow("Sem acesso");
      expect(db.$transaction).not.toHaveBeenCalled();
    },
  );
});
