import "reflect-metadata";
import { describe, it, expect, vi } from "vitest";
import { readTenantMenu, saveTenantMenu, validateTenantMenu } from "./menu-configuration";
import { UsersController } from "./users.controller";
import { PERMISSIONS_KEY } from "../auth/permissions.decorator";
import { PERMISSIONS } from "../auth/permissions.constants";
import { moduleAwarePermissions } from "../auth/effective-permissions";
const current = (overrides = {}) =>
  ({
    surface: "tenant",
    tenantId: "tenant-a",
    userId: "user-a",
    membershipId: "member-a",
    roleKey: "agent",
    permissions: ["settings.manage"],
    ...overrides,
  }) as Parameters<typeof readTenantMenu>[1];
const layout = { groups: [{ id: "chat", title: "Chat", items: ["/chat/inbox"] }], hidden: [] };
describe("menu compartilhado por tenant", () => {
  it("valida restauração, nomes únicos e destinos internos sem aceitar escopos do cliente", () => {
    expect(validateTenantMenu(null)).toBeNull();
    expect(validateTenantMenu(layout)).toEqual(layout);
    for (const bad of [
      undefined,
      [],
      { ...layout, tenantId: "foreign" },
      { groups: [...layout.groups, { id: "x", title: " CHAT ", items: [] }], hidden: [] },
      { groups: [{ id: "x", title: "x", items: ["https://evil.test"] }], hidden: [] },
      { groups: [{ id: "x", title: "x", items: ["//evil.test"] }], hidden: [] },
    ])
      expect(() => validateTenantMenu(bad)).toThrow();
  });
  it("leitura interna não exige permissão de edição e usa tenant da sessão", async () => {
    const db = { $queryRaw: vi.fn().mockResolvedValue([{ revision: 3, configuration: layout }]) };
    const result = await readTenantMenu(
      db as Parameters<typeof readTenantMenu>[0],
      current({ permissions: [] }),
    );
    expect(result).toEqual({ revision: 3, configuration: layout, canConfigure: false });
    expect(db.$queryRaw.mock.calls[0][0].values).toEqual(["tenant-a"]);
    await expect(
      readTenantMenu(
        db as Parameters<typeof readTenantMenu>[0],
        current({ roleKey: "customer_portal" }),
      ),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      readTenantMenu(db as Parameters<typeof readTenantMenu>[0], current({ surface: "platform" })),
    ).rejects.toMatchObject({ status: 403 });
  });
  it("recusa gravação sem grant, portal ou impersonação antes de acessar o banco", async () => {
    const db = { $transaction: vi.fn() };
    for (const user of [
      current({ permissions: [] }),
      current({ permissions: ["menu.configure"] }),
      current({ roleKey: "customer_portal" }),
      current({ impersonationSessionId: "imp" }),
    ])
      await expect(
        saveTenantMenu(db as Parameters<typeof saveTenantMenu>[0], user, 0, layout),
      ).rejects.toMatchObject({ status: 403 });
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it("grava atomicamente com revisão e filtro da tenant autenticada", async () => {
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ revision: 2 }])
        .mockResolvedValueOnce([{ revision: 3 }]),
    };
    const db = { $transaction: vi.fn((fn) => fn(tx)) };
    expect(
      await saveTenantMenu(db as Parameters<typeof saveTenantMenu>[0], current(), 2, layout),
    ).toEqual({ revision: 3, configuration: layout, canConfigure: true });
    expect(tx.$queryRaw.mock.calls[1][0].values).toEqual(["tenant-a"]);
    expect(tx.$queryRaw.mock.calls[2][0].values).toEqual(["tenant-a", JSON.stringify(layout)]);
  });
  it("rejeita versão antiga sem gravar e mantém revisão no reset", async () => {
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ revision: 2 }]),
    };
    const db = { $transaction: vi.fn((fn) => fn(tx)) };
    await expect(
      saveTenantMenu(db as Parameters<typeof saveTenantMenu>[0], current(), 1, layout),
    ).rejects.toMatchObject({ status: 409 });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
    await expect(
      saveTenantMenu(db as Parameters<typeof saveTenantMenu>[0], current(), -1, layout),
    ).rejects.toMatchObject({ status: 400 });
    tx.$queryRaw
      .mockReset()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ revision: 2 }])
      .mockResolvedValueOnce([{ revision: 3 }]);
    expect(
      (await saveTenantMenu(db as Parameters<typeof saveTenantMenu>[0], current(), 2, null))
        .configuration,
    ).toBeNull();
  });
  it("declara grant exclusivo de edição no backend e preserva leitura sem grant", () => {
    expect(
      Reflect.getMetadata(PERMISSIONS_KEY, UsersController.prototype.updateTenantMenu),
    ).toEqual(["settings.manage"]);
    expect(
      Reflect.getMetadata(PERMISSIONS_KEY, UsersController.prototype.tenantMenu),
    ).toBeUndefined();
    expect(PERMISSIONS).toContain("settings.manage");
    expect(PERMISSIONS).not.toContain("menu.configure");
  });
});
