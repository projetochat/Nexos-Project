import { describe, it, expect, vi } from "vitest";
import { acknowledgeReactionResponse } from "./confirmed-reaction-response";
import { sanitizeReaction } from "./reaction-emoji";
describe("confirmed reaction response", () => {
  it("accepts complete Unicode emoji sequences and rejects text or multiple emoji", () => {
    for (const value of ["👨‍👩‍👧‍👦", "👩🏽‍💻", "🇧🇷", "❤️", "👍"]) expect(sanitizeReaction(value)).toBe(value);
    for (const value of ["hello", "👍👍", "a👍", "👍abc"])
      expect(() => sanitizeReaction(value)).toThrow();
    expect(sanitizeReaction(null)).toBeNull();
    expect(sanitizeReaction("")).toBeNull();
  });
  it("acknowledges only messages predating the request and preserves newer unread messages", async () => {
    const cutoff = new Date("2026-11-23T12:00:00Z");
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: "conversation" }]),
      $executeRaw: vi.fn(),
      message: { updateMany: vi.fn(), count: vi.fn().mockResolvedValue(1) },
      conversation: { update: vi.fn() },
    };
    expect(
      await acknowledgeReactionResponse(
        tx as never,
        { tenantId: "tenant" } as never,
        "conversation",
        cutoff,
      ),
    ).toBe(1);
    expect(tx.message.updateMany).toHaveBeenCalledWith({
      where: {
        tenantId: "tenant",
        conversationId: "conversation",
        direction: "INBOUND",
        readAt: null,
        createdAt: { lte: cutoff },
      },
      data: { readAt: expect.any(Date) },
    });
    expect(tx.conversation.update).toHaveBeenCalledWith({
      where: { tenantId_id: { tenantId: "tenant", id: "conversation" } },
      data: { unreadCount: 1 },
    });
    const sql = tx.$executeRaw.mock.calls[0][0];
    expect(sql.values).toContain("tenant");
    expect(sql.values).toContain("conversation");
    expect(sql.values).toContain(cutoff);
    expect(sql.strings.join("")).toContain("GREATEST");
  });
});
