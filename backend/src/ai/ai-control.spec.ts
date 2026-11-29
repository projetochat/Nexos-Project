import { expect, it, vi } from "vitest";
import { assertAiDispatch, retakeAi } from "./ai-control";
it("rejects a stale queued AI response after human retake before provider admission", async () => {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    aiConversationControl: {
      findUnique: vi.fn().mockResolvedValue({ revision: 8, controller: "HUMAN" }),
    },
  };
  await expect(
    assertAiDispatch(tx as never, {
      tenantId: "tenant",
      conversationId: "cv",
      clientMessageId: "ai-controlled:7:message",
    }),
  ).rejects.toThrow("não controla");
  expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
});
it("retake increments revision and suspends automation atomically with its audit", async () => {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    aiConversationControl: {
      findUnique: vi.fn().mockResolvedValue({ revision: 7, controller: "COPILOT" }),
      update: vi.fn(),
    },
    conversationRoutingHistory: { create: vi.fn() },
  };
  await retakeAi(tx as never, "tenant", "cv", "human");
  expect(tx.aiConversationControl.update).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({
        revision: { increment: 1 },
        automaticSuspended: true,
        pendingToken: null,
      }),
    }),
  );
  expect(tx.conversationRoutingHistory.create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({ actorMembershipId: "human", action: "ai.human_retake" }),
    }),
  );
});

it("ordinary human interaction does not disable a future configured Copilot takeover", async () => {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    aiConversationControl: {
      findUnique: vi.fn().mockResolvedValue({ controller: "HUMAN", automaticSuspended: false }),
      update: vi.fn(),
    },
  };
  await retakeAi(tx as never, "tenant", "cv", "human");
  expect(tx.aiConversationControl.update).not.toHaveBeenCalled();
});
