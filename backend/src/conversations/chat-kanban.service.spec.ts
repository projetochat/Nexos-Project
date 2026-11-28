import { describe, it, expect, vi } from "vitest";
import { ChatKanbanService, validateKanbanStages } from "./chat-kanban.service";
const c = {
  tenantId: "tenant",
  membershipId: "member",
  userId: "user",
  permissions: ["kanban.access", "kanban.configure"],
  roleKey: "tenant_admin",
};
describe("tenant-shared Kanban", () => {
  it("validates stage identity, name, color and count", () => {
    expect(validateKanbanStages([{ id: "one", name: " A ", color: "#123456" }])[0].name).toBe("A");
    for (const input of [
      [{ id: "one", name: "", color: "#123456" }],
      [{ id: "one", name: "A", color: "red" }],
      Array(21).fill({ id: "one", name: "A", color: "#123456" }),
      [{ id: "one", name: "A", color: "#123456", tenantId: "other" }],
    ])
      expect(() => validateKanbanStages(input)).toThrow();
  });
  it("saves a qualified lead stage while preserving the initial stage", async () => {
    const stages = [
      { id: "qualificar", name: "Qualificar", color: "#64748b" },
      { id: "lead-qualified", name: "Lead Qualificado", color: "#22C55E" },
    ];
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: "member" }])
        .mockResolvedValueOnce([{ locked: true }])
        .mockResolvedValueOnce([{ revision: 0, stages: stages.slice(0, 1) }]),
      $executeRaw: vi.fn().mockResolvedValue(1),
    };
    const service = new ChatKanbanService(
      { $transaction: vi.fn((fn) => fn(tx)) } as never,
      { assertFeature: vi.fn() } as never,
    );
    await expect(service.configure(c as never, { revision: 0, stages })).resolves.toEqual({
      revision: 1,
      stages,
    });
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
  });
  it("does not save after membership revocation", async () => {
    const tx = { $queryRaw: vi.fn().mockResolvedValue([]), $executeRaw: vi.fn() };
    const db = { $transaction: vi.fn((fn) => fn(tx)) };
    const s = new ChatKanbanService(db as never, { assertFeature: vi.fn() } as never);
    await expect(
      s.configure(c as never, {
        revision: 0,
        stages: [{ id: "qualificar", name: "Qualificar", color: "#64748b" }],
      }),
    ).rejects.toThrow("Vínculo");
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
  it("rejects a configuration revision changed in another tab", async () => {
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: "member" }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ revision: 2, stages: [] }]),
      $executeRaw: vi.fn(),
    };
    const db = { $transaction: vi.fn((fn) => fn(tx)) };
    const s = new ChatKanbanService(db as never, { assertFeature: vi.fn() } as never);
    await expect(
      s.configure(c as never, {
        revision: 0,
        stages: [{ id: "qualificar", name: "Qualificar", color: "#64748b" }],
      }),
    ).rejects.toThrow("alterado");
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
  it("cannot move a conversation outside visibility", async () => {
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: "member" }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ revision: 0, stages: [] }]),
      $executeRaw: vi.fn(),
      conversation: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    const s = new ChatKanbanService(
      { $transaction: vi.fn((fn) => fn(tx)) } as never,
      { assertFeature: vi.fn() } as never,
    );
    await expect(
      s.move(c as never, { revision: 0, conversationId: "hidden", stageId: null }),
    ).rejects.toThrow("indisponível");
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(tx.conversation.findFirst.mock.calls[0][0].where.AND).toContainEqual({
      tenantId: "tenant",
      id: "hidden",
      archivedAt: null,
    });
  });
});
