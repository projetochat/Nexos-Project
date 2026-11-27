import { describe, it, expect, vi } from "vitest";
import { MetaConnectionService } from "./meta-connection.service";
const io = vi.hoisted(() => ({ verifyAssets: vi.fn(), subscribe: vi.fn(), exchange: vi.fn() }));
vi.mock("./meta-cloud.protocol", () => ({
  MetaCloudClient: class {
    verifyAssets = io.verifyAssets;
    subscribe = io.subscribe;
  },
}));
vi.mock("./meta-oauth-exchange", () => ({ exchangeMetaCode: io.exchange }));
const c = {
  tenantId: "tenant",
  membershipId: "member",
  userId: "user",
  sid: "session",
  roleKey: "agent",
  connectionIds: ["conn"],
  permissions: ["connections.update"],
};
function fixture(revoked = false) {
  io.verifyAssets.mockReset().mockResolvedValue({ phone: "5511999999999" });
  io.subscribe.mockReset().mockResolvedValue(undefined);
  io.exchange.mockReset().mockResolvedValue("synthetic-token");
  const tx = {
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
    messagingConnection: { findFirst: vi.fn() },
  };
  const app = {
    tenant_id: "tenant",
    id: "app",
    app_id: "123456",
    graph_version: "v24.0",
    revision: 1,
    login_config_id: "12345678",
    secret_box: {},
  };
  const snapshot = {
    app,
    binding: {
      app_key: "app",
      waba_id: "1234567",
      phone_id: "12345678",
      revision: 1,
      token_box: {},
    },
    connection: { id: "conn", updatedAt: new Date() },
  };
  const store = {
    context: vi.fn(),
    db: { $transaction: vi.fn((fn) => fn(tx)) },
    actor: vi.fn().mockResolvedValue({ ...c, connectionIds: revoked ? [] : ["conn"] }),
    binding: vi.fn(async (actor) => {
      if (!actor.connectionIds.includes("conn")) throw Error("scope revoked");
      return snapshot;
    }),
    crypto: {
      open: vi.fn().mockReturnValue({
        appSecret: "synthetic-secret",
        verifyToken: "synthetic-verify",
        accessToken: "synthetic-token",
      }),
    },
    audit: vi.fn(),
  };
  return {
    store,
    tx,
    service: new MetaConnectionService(
      store as never,
      { get: () => "https://dev.example.test" } as never,
    ),
  };
}
describe("Meta configuration authorization", () => {
  it("revalidates connection scope before manual verification IO", async () => {
    const f = fixture(true);
    await expect(f.service.verify(c as never, "conn")).rejects.toThrow("revoked");
    expect(io.verifyAssets).not.toHaveBeenCalled();
    expect(io.subscribe).not.toHaveBeenCalled();
  });
  it("revalidates scope before creating a login state", async () => {
    const f = fixture(true);
    await expect(f.service.startLogin(c as never, "conn")).rejects.toThrow("revoked");
    expect(f.tx.$executeRaw).not.toHaveBeenCalled();
  });
  it("does not subscribe after access was revoked during asset verification", async () => {
    const f = fixture();
    f.store.actor.mockResolvedValueOnce(c).mockResolvedValue({ ...c, connectionIds: [] });
    await expect(f.service.verify(c as never, "conn")).rejects.toThrow("revoked");
    expect(io.verifyAssets).toHaveBeenCalledOnce();
    expect(io.subscribe).not.toHaveBeenCalled();
  });
  it("uses the current scope, not the persisted old callback context", async () => {
    const f = fixture(true);
    f.tx.$queryRaw.mockResolvedValue([
      {
        tenant_id: "tenant",
        connection_id: "conn",
        app_key: "app",
        app_revision: 1,
        actor_context: c,
      },
    ]);
    await expect(f.service.finishLogin("a".repeat(43), "synthetic-code")).rejects.toThrow(
      "revoked",
    );
    expect(io.exchange).not.toHaveBeenCalled();
    expect(io.subscribe).not.toHaveBeenCalled();
  });
  it("rejects a consumed or expired state before exchanging any code", async () => {
    const f = fixture();
    f.tx.$queryRaw.mockResolvedValue([]);
    await expect(f.service.finishLogin("a".repeat(43), "synthetic-code")).rejects.toThrow(
      "expirada",
    );
    expect(io.exchange).not.toHaveBeenCalled();
  });
  it("does not overwrite a pause committed during connection verification", async () => {
    const f = fixture(),
      updatedAt = new Date("2026-11-24T00:00:00Z");
    Object.assign(f.store, {
      app: vi.fn().mockResolvedValue({ revision: 1 }),
      crypto: { ...f.store.crypto, seal: vi.fn().mockReturnValue({}) },
    });
    f.tx.messagingConnection.findFirst.mockResolvedValue({ updatedAt, ownerPhoneNormalized: null });
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    Object.assign(f.tx.messagingConnection, { updateMany, update: vi.fn().mockResolvedValue({}) });
    f.tx.$executeRaw.mockResolvedValue(1);
    await expect(
      (f.service as unknown as { commit: MetaConnectionService["commit"] }).commit(
        c,
        "conn",
        { id: "app", revision: 1 },
        { revision: 1 },
        "synthetic-token",
        { phone: "5511999999999" },
        undefined,
        updatedAt,
      ),
    ).rejects.toThrow("situação atual foi preservada");
    expect(updateMany.mock.calls[0][0].where.updatedAt).toBe(updatedAt);
    expect(f.store.audit).not.toHaveBeenCalled();
  });
});
