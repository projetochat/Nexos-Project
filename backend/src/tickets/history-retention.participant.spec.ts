import { describe, expect, it, vi } from "vitest";
import { detachTicketReferencesForHistoryRetention } from "./contact-reference.participant";

describe("history retention ticket references", () => {
  for (const scenario of [
    {
      conversationId: "keep",
      aiExecutionId: "remove-ai",
      conversations: ["remove"],
      ai: ["remove-ai"],
      expected: { conversationId: "keep", aiExecutionId: null },
    },
    {
      conversationId: "remove",
      aiExecutionId: "keep-ai",
      conversations: ["remove"],
      ai: [],
      expected: { conversationId: null, aiExecutionId: "keep-ai" },
    },
  ])
    it(`preserves unrelated references ${scenario.conversationId}`, async () => {
      const tx = {
        $queryRaw: vi.fn().mockResolvedValue([
          {
            id: "ticket",
            conversationId: scenario.conversationId,
            aiExecutionId: scenario.aiExecutionId,
          },
        ]),
        ticket: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
        ticketHistory: { createMany: vi.fn().mockResolvedValue({ count: 1 }) },
      };
      await detachTicketReferencesForHistoryRetention(tx as never, {
        tenantId: "tenant",
        conversationIds: scenario.conversations,
        aiExecutionIds: scenario.ai,
        actorMembershipId: "actor",
      });
      expect(tx.ticket.updateMany.mock.calls[0][0]).toEqual({
        where: { tenantId: "tenant", id: "ticket" },
        data: scenario.expected,
      });
      expect(tx.$queryRaw.mock.calls[0][0].strings.join("")).toContain("FOR UPDATE");
      expect(tx.ticketHistory.createMany.mock.calls[0][0].data[0]).toMatchObject({
        actorMembershipId: "actor",
        toValue: JSON.stringify(scenario.expected),
      });
    });
});
