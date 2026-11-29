import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AiRuntimeService } from "./ai-runtime.service";

beforeEach(() =>
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw Error("External network forbidden");
    }),
  ),
);
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

function fixture() {
  const db = {
    conversation: {
      findFirst: vi.fn().mockResolvedValue({ id: "conversation", assignedMembershipId: "owner" }),
    },
    aiConversationControl: { upsert: vi.fn() },
    conversationRoutingHistory: { create: vi.fn() },
    $queryRaw: vi.fn().mockResolvedValue([]),
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation((callback) => callback(db));
  const providers = { generate: vi.fn() };
  const runtime = new AiRuntimeService(
    db as never,
    {} as never,
    providers as never,
    {} as never,
    {} as never,
    {} as never,
  );
  return { db, runtime, providers };
}

it("does not let another attendant reenable a suspended automation merely through visibility", async () => {
  const { db, runtime } = fixture();
  await expect(
    runtime.reenable("conversation", {
      tenantId: "tenant",
      membershipId: "colleague",
      permissions: ["messages.send", "ai_agents.read"],
    } as never),
  ).rejects.toThrow("reabilitar");
  expect(db.aiConversationControl.upsert).not.toHaveBeenCalled();
});

it("reenables only explicitly and records the responsible human in the same transaction", async () => {
  const { db, runtime } = fixture();
  db.aiConversationControl.upsert.mockResolvedValue({});
  // The read after committing is intentionally isolated from the write assertion.
  vi.spyOn(runtime, "control").mockResolvedValue({
    controller: "HUMAN",
    automaticSuspended: false,
    agentId: null,
    alertJson: null,
  });
  await runtime.reenable("conversation", { tenantId: "tenant", membershipId: "owner" } as never);
  expect(db.$transaction).toHaveBeenCalledOnce();
  expect(db.aiConversationControl.upsert).toHaveBeenCalledWith(
    expect.objectContaining({
      update: expect.objectContaining({
        automaticSuspended: false,
        pendingToken: null,
        revision: { increment: 1 },
      }),
    }),
  );
  expect(db.conversationRoutingHistory.create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({
        actorMembershipId: "owner",
        action: "ai.automatic_reenabled",
      }),
    }),
  );
});
