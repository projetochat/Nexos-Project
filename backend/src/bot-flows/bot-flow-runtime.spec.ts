import { it, expect, vi, beforeEach } from "vitest";
const gates = vi.hoisted(() => ({ feature: vi.fn(async () => {}) }));
vi.mock("../platform/plan-entitlement.service", () => ({
  PlanEntitlementService: class {
    assertFeature = gates.feature;
  },
}));
vi.mock("../platform/product-connection-license.service", () => ({
  assertProductConnectionUse: vi.fn(async () => {}),
}));
import { assertProductConnectionUse } from "../platform/product-connection-license.service";
import { advanceBotInbound, prepareBotInbound, assertBotMessageDispatch } from "./bot-flow-runtime";
const graph = {
  nodes: [
    { id: "s", type: "start", x: 0, y: 0 },
    { id: "m", type: "message", text: "Olá", x: 1, y: 1 },
    { id: "q", type: "question", text: "Qual setor?", x: 2, y: 2 },
    { id: "e", type: "end", x: 3, y: 3 },
  ],
  edges: [
    { id: "a", source: "s", target: "m" },
    { id: "b", source: "m", target: "q" },
    { id: "c", source: "q", target: "e" },
  ],
};
const context = {
  tenantId: "tenant",
  conversationId: "conversation",
  connectionId: "connection",
  createdConversation: true,
};
function db() {
  return {
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(async () => 1),
    message: {
      findFirst: vi.fn(async () => ({ createdAt: new Date("2026-11-18T12:00:00Z") })),
      create: vi.fn(
        async (
          input: Parameters<Parameters<typeof prepareBotInbound>[0]["message"]["create"]>[0],
        ) => ({ id: "message-" + input.data.clientMessageId, ...input.data }),
      ),
    },
    outboxEvent: { create: vi.fn() },
    conversation: { update: vi.fn() },
    department: { findFirst: vi.fn() },
  };
}
beforeEach(() => vi.clearAllMocks());
it("starts only on a new conversation and suppresses legacy automatic replies", async () => {
  const tx = db();
  tx.$queryRaw
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ release_id: "release" }])
    .mockResolvedValueOnce([]);
  expect(await prepareBotInbound(tx as Parameters<typeof prepareBotInbound>[0], context)).toEqual({
    suppressAutomaticReply: true,
    advance: true,
  });
  expect(tx.$executeRaw).toHaveBeenCalledOnce();
  expect(assertProductConnectionUse).toHaveBeenCalledWith(tx, "tenant", "connection", "chat");
});
it("does not start a bot retroactively on existing conversations", async () => {
  const tx = db();
  tx.$queryRaw
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ release_id: "release" }])
    .mockResolvedValueOnce([]);
  expect(
    (
      await prepareBotInbound(tx as Parameters<typeof prepareBotInbound>[0], {
        ...context,
        createdConversation: false,
      })
    ).advance,
  ).toBe(false);
  expect(tx.$executeRaw).not.toHaveBeenCalled();
});
it("persists steps and outbox with strictly increasing timestamps and unique inbound keys", async () => {
  const tx = db();
  tx.$queryRaw
    .mockResolvedValueOnce([
      { assignedMembershipId: null, status: "ABERTA", externalChatId: "remote", isGroup: false },
    ])
    .mockResolvedValueOnce([{ release_id: "release", status: "READY", cursor: null, graph }]);
  await advanceBotInbound(tx as Parameters<typeof advanceBotInbound>[0], {
    ...context,
    messageId: "inbound",
    answer: "Oi",
    now: new Date("2026-11-18T11:00:00Z"),
  });
  expect(tx.message.create).toHaveBeenCalledTimes(2);
  const messages = tx.message.create.mock.calls.map(([input]) => input.data);
  expect(messages.map((message) => message.content)).toEqual(["Olá", "Qual setor?"]);
  expect(messages[1].createdAt.getTime()).toBe(messages[0].createdAt.getTime() + 1);
  expect(messages[0].clientMessageId).toBe("bot:release:inbound:0");
  expect(messages[1].clientMessageId).toBe("bot:release:inbound:1");
  expect(tx.outboxEvent.create).toHaveBeenCalledTimes(2);
});
it("does not replay an already persisted inbound event", async () => {
  const tx = db();
  tx.$queryRaw
    .mockResolvedValueOnce([
      { assignedMembershipId: null, status: "ABERTA", externalChatId: "remote", isGroup: false },
    ])
    .mockResolvedValueOnce([{ release_id: "release", status: "READY", cursor: null, graph }]);
  tx.$executeRaw.mockResolvedValueOnce(0);
  await advanceBotInbound(tx as Parameters<typeof advanceBotInbound>[0], {
    ...context,
    messageId: "duplicate",
    answer: "Oi",
    now: new Date(),
  });
  expect(tx.message.create).not.toHaveBeenCalled();
  expect(tx.outboxEvent.create).not.toHaveBeenCalled();
});
it("stops a run after human assignment without emitting bot messages", async () => {
  const tx = db();
  tx.$queryRaw.mockResolvedValueOnce([
    { assignedMembershipId: "human", status: "ABERTA", externalChatId: "remote", isGroup: false },
  ]);
  await advanceBotInbound(tx as Parameters<typeof advanceBotInbound>[0], {
    ...context,
    messageId: "inbound",
    answer: "Oi",
    now: new Date(),
  });
  expect(tx.$executeRaw).toHaveBeenCalledOnce();
  expect(tx.message.create).not.toHaveBeenCalled();
});
it.each([
  { status: "STOPPED", assignedMembershipId: null, bound: true },
  { status: "WAITING", assignedMembershipId: "human", bound: true },
  { status: "WAITING", assignedMembershipId: null, bound: false },
])("blocks dispatch after stop, intervention or unbinding", async (state) => {
  const tx = db();
  tx.$queryRaw.mockResolvedValue([state]);
  await expect(
    assertBotMessageDispatch(
      tx as Parameters<typeof assertBotMessageDispatch>[0],
      "tenant",
      "conversation",
      "connection",
      "bot:release:event:0",
    ),
  ).rejects.toThrow();
  expect(tx.message.create).not.toHaveBeenCalled();
});
it("records invalid runtime graph failure without emitting effects", async () => {
  const tx = db();
  tx.$queryRaw
    .mockResolvedValueOnce([
      { assignedMembershipId: null, status: "ABERTA", externalChatId: "remote", isGroup: false },
    ])
    .mockResolvedValueOnce([
      { release_id: "release", status: "READY", cursor: null, graph: { nodes: [], edges: [] } },
    ]);
  expect(
    await advanceBotInbound(tx as Parameters<typeof advanceBotInbound>[0], {
      ...context,
      messageId: "inbound",
      answer: "Oi",
      now: new Date(),
    }),
  ).toEqual({ failed: true, transferred: false });
  expect(tx.message.create).not.toHaveBeenCalled();
});

it("does not send when Chat is disabled even with a licensed connection", async () => {
  const tx = db();
  tx.$queryRaw.mockResolvedValue([
    { status: "WAITING", assignedMembershipId: null, handoff_membership_id: null, bound: true },
  ]);
  gates.feature.mockRejectedValueOnce(new Error("Chat desativado"));
  await expect(
    assertBotMessageDispatch(
      tx as Parameters<typeof assertBotMessageDispatch>[0],
      "tenant",
      "conversation",
      "connection",
      "bot:release:event:0",
    ),
  ).rejects.toThrow("Chat desativado");
  expect(assertProductConnectionUse).not.toHaveBeenCalled();
});
it("allows the final bot message after automatic handoff to the captured attendant", async () => {
  const tx = db();
  tx.$queryRaw.mockResolvedValue([
    {
      status: "COMPLETED",
      assignedMembershipId: "automatic-agent",
      handoff_membership_id: "automatic-agent",
      bound: true,
    },
  ]);
  await expect(
    assertBotMessageDispatch(
      tx as Parameters<typeof assertBotMessageDispatch>[0],
      "tenant",
      "conversation",
      "connection",
      "bot:release:event:0",
    ),
  ).resolves.toBeUndefined();
  expect(gates.feature).toHaveBeenCalledWith("tenant", "chat");
});
