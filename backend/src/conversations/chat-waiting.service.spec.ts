import type { Prisma } from "../generated/prisma";
import "reflect-metadata";
import { describe, it, expect, vi } from "vitest";
vi.mock("../control/audit-append.participant", () => ({
  appendChatWaitingConfigurationAudit: vi.fn(),
}));
import { appendChatWaitingConfigurationAudit } from "../control/audit-append.participant";
import { ChatWaitingService } from "./chat-waiting.service";
import { defaultChatWaitingConfiguration } from "./chat-waiting-policy";
const current = {
  tenantId: "a",
  membershipId: "actor",
  userId: "user",
  roleKey: "tenant_admin",
  permissions: ["chat.configure"],
  surface: "tenant",
};
function fixture(previous?: unknown) {
  const tx = {
    $queryRaw: vi.fn(async (sql: Prisma.Sql) => {
      const text = sql.strings.join("?");
      if (text.includes("SELECT m.id")) return [{ id: "actor" }];
      if (text.includes("SELECT revision,configuration")) return previous ? [previous] : [];
      return [{ id: "a" }];
    }),
    $executeRaw: vi.fn(),
  };
  const prisma = {
    ...tx,
    $transaction: vi.fn(async <T>(fn: (transaction: typeof tx) => Promise<T>) => fn(tx)),
  };
  const entitlements = { assertFeature: vi.fn() };
  return {
    tx,
    prisma,
    entitlements,
    service: new ChatWaitingService(prisma as never, entitlements as never),
  };
}
function active() {
  const c = defaultChatWaitingConfiguration();
  c.enabled = true;
  c.queues.ativas = { enabled: true, agentMinutes: 5, supervisionMinutes: 10 };
  return c;
}
describe("waiting persistence and authorization", () => {
  it("returns disabled defaults without creating any data", async () => {
    const f = fixture();
    expect(await f.service.getConfiguration(current as never)).toMatchObject({
      revision: 0,
      configuration: { enabled: false, popupIntervalMinutes: 30 },
    });
    expect(f.tx.$executeRaw).not.toHaveBeenCalled();
  });
  it("rejects portal and impersonated sessions before accessing configuration", async () => {
    for (const extra of [
      { portalAccessId: "p" },
      { impersonationSessionId: "i" },
      { surface: "central" },
    ]) {
      const f = fixture();
      await expect(f.service.getConfiguration({ ...current, ...extra } as never)).rejects.toThrow();
      expect(f.tx.$queryRaw).not.toHaveBeenCalled();
    }
  });
  it("requires the Chat entitlement", async () => {
    const f = fixture();
    f.entitlements.assertFeature.mockRejectedValueOnce(new Error("CHAT_DISABLED"));
    await expect(f.service.getConfiguration(current as never)).rejects.toThrow("CHAT_DISABLED");
    expect(f.tx.$queryRaw).not.toHaveBeenCalled();
  });
  it("writes configuration and audit within the same transaction", async () => {
    const f = fixture();
    const result = await f.service.saveConfiguration(current as never, {
      expectedRevision: 0,
      configuration: active(),
    });
    expect(result.revision).toBe(1);
    expect(f.tx.$executeRaw).toHaveBeenCalledOnce();
    expect(appendChatWaitingConfigurationAudit).toHaveBeenLastCalledWith(
      f.tx,
      current,
      expect.objectContaining({ revision: 1 }),
    );
  });
  it("rejects stale configuration rather than overwriting another editor", async () => {
    const f = fixture({ revision: 2, configuration: active() });
    await expect(
      f.service.saveConfiguration(current as never, {
        expectedRevision: 1,
        configuration: active(),
      }),
    ).rejects.toThrow("alterada");
    expect(f.tx.$executeRaw).not.toHaveBeenCalled();
  });
  it("revalidates the editor membership before writing", async () => {
    const f = fixture();
    f.tx.$queryRaw.mockImplementation(async () => []);
    await expect(
      f.service.saveConfiguration(current as never, {
        expectedRevision: 0,
        configuration: active(),
      }),
    ).rejects.toThrow("perfil");
    expect(f.tx.$executeRaw).not.toHaveBeenCalled();
  });
  it("propagates audit failure so the transaction cannot commit configuration alone", async () => {
    const f = fixture();
    vi.mocked(appendChatWaitingConfigurationAudit).mockRejectedValueOnce(new Error("AUDIT_FAILED"));
    await expect(
      f.service.saveConfiguration(current as never, {
        expectedRevision: 0,
        configuration: active(),
      }),
    ).rejects.toThrow("AUDIT_FAILED");
  });
  it("restores defaults without deleting waiting messages or checkpoints", async () => {
    const f = fixture({ revision: 3, configuration: active() });
    expect(
      await f.service.saveConfiguration(current as never, {
        expectedRevision: 3,
        configuration: null,
      }),
    ).toMatchObject({ revision: 4, configuration: { enabled: false } });
    expect(
      f.tx.$executeRaw.mock.calls.every(([sql]) => !sql.strings.join("").includes("DELETE")),
    ).toBe(true);
  });
  it("handles concurrent checkpoint serialization conflicts without duplicate popups", async () => {
    const f = fixture();
    f.prisma.$transaction.mockRejectedValueOnce(
      Object.assign(new Error("serialization"), { code: "P2034" }),
    );
    expect(await f.service.claimAlerts(current as never)).toEqual({ enabled: true, items: [] });
  });
});
