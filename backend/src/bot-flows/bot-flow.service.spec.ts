import { describe, it, expect, vi } from "vitest";
vi.stubEnv("TRIXUS_BOT_FLOWS_ENABLED", "true");
import { BotFlowService } from "./bot-flow.service";
import type { AuthenticatedUser } from "../auth/auth.types";
const current = {
  tenantId: "tenant",
  membershipId: "member",
  userId: "user",
  surface: "tenant",
  roleKey: "tenant_admin",
} as AuthenticatedUser;
const graph = {
  nodes: [
    { id: "s", type: "start", x: 0, y: 0 },
    { id: "e", type: "end", x: 1, y: 0 },
  ],
  edges: [{ id: "a", source: "s", target: "e" }],
};
function fixture(rows: unknown[][] = []) {
  const tx = {
    $queryRaw: vi.fn(async () => rows.shift() ?? []),
    $executeRaw: vi.fn(async () => 1),
    messagingConnection: { findFirst: vi.fn(async () => ({ id: "connection" })) },
    department: { findFirst: vi.fn(async () => ({ id: "department" })) },
  };
  const prisma = { ...tx, $transaction: vi.fn(async (fn: (db: typeof tx) => unknown) => fn(tx)) };
  const entitlements = { assertFeature: vi.fn(async () => {}) };
  return {
    tx,
    prisma,
    entitlements,
    service: new BotFlowService(prisma as never, entitlements as never),
  };
}
describe("bot persistence boundaries", () => {
  it("rejects portal access before touching persistence", async () => {
    const f = fixture();
    await expect(f.service.list({ ...current, portalAccessId: "portal" })).rejects.toThrow(
      "Sessão",
    );
    expect(f.tx.$queryRaw).not.toHaveBeenCalled();
  });
  it("does not save on an optimistic version conflict", async () => {
    const f = fixture([[], [{ id: "member" }], [{ id: "flow", revision: 2 }]]);
    await expect(
      f.service.save(current, {
        id: "flow",
        name: "Fluxo",
        graph: graph as never,
        expectedRevision: 1,
      }),
    ).rejects.toThrow("alterado");
    expect(f.tx.$executeRaw).not.toHaveBeenCalled();
  });
  it("does not publish outside the actor connection scope", async () => {
    const f = fixture([[], [{ id: "member" }]]);
    await expect(
      f.service.publish({ ...current, connectionIds: ["other"] }, "flow", "connection", 1),
    ).rejects.toThrow("escopo");
    expect(f.tx.messagingConnection.findFirst).not.toHaveBeenCalled();
    expect(f.tx.$executeRaw).not.toHaveBeenCalled();
  });
  it("rejects incomplete draft publication without changing bindings", async () => {
    const f = fixture([
      [],
      [{ id: "member" }],
      [{ id: "flow", revision: 1, graph: { nodes: [], edges: [] } }],
    ]);
    await expect(f.service.publish(current, "flow", "connection", 1)).rejects.toThrow("início");
    expect(f.tx.$executeRaw).not.toHaveBeenCalled();
  });
  it("rechecks the active actor before saving", async () => {
    const f = fixture([[], []]);
    await expect(
      f.service.save(current, { name: "Fluxo", graph: graph as never, expectedRevision: 0 }),
    ).rejects.toThrow("perfil");
    expect(f.tx.$executeRaw).not.toHaveBeenCalled();
  });
});
