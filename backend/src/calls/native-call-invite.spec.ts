import { expect, it, vi } from "vitest";
import { NativeCallService } from "./native-call.service";
it("deduplicates an uncertain send attempt but allows another explicit send with the same protocol URL", async () => {
  const room = {
    id: "room",
    conversationId: "conversation",
    mode: "VIDEO",
    endedAt: null,
    inviteExpiresAt: new Date(Date.now() + 60000),
    inviteMessageId: "first",
  };
  const messages = new Map<string, string>();
  const sendText = vi.fn(async (_id, body) => {
    if (!messages.has(body.clientMessageId))
      messages.set(body.clientMessageId, String(messages.size + 1));
    return { id: messages.get(body.clientMessageId) };
  });
  const service = Object.assign(Object.create(NativeCallService.prototype), {
    assertEnabled: vi.fn(),
    capabilities: () => ({ publicReady: true, relayReady: true }),
    config: { get: () => "" },
    db: { $transaction: async (fn) => fn({}) },
    host: async () => room,
    active: async (_tx, r) => r,
    protocolInvitation: async () => ({ url: "https://trixus.invalid/c#unchanged" }),
    messages: { sendText },
  }) as NativeCallService;
  const first = "00000000-0000-4000-8000-000000000001",
    next = "00000000-0000-4000-8000-000000000002";
  await service.invite("room", "", {} as never, first);
  await service.invite("room", "", {} as never, first);
  await service.invite("room", "", {} as never, next);
  expect(messages.size).toBe(2);
  expect(sendText.mock.calls[0][1].clientMessageId).toBe(sendText.mock.calls[1][1].clientMessageId);
  expect(sendText.mock.calls[2][1].clientMessageId).not.toBe(
    sendText.mock.calls[0][1].clientMessageId,
  );
  expect(new Set(sendText.mock.calls.map((call) => call[1].content)).size).toBe(1);
  await expect(service.invite("room", "", {} as never, "invalid")).rejects.toThrow(
    "Tentativa de envio inválida.",
  );
});
it("looks up a contact room within the current tenant, membership and session", async () => {
  const findFirst = vi.fn(async (_query: unknown) => null);
  const service = Object.assign(Object.create(NativeCallService.prototype), {
    db: { nativeCall: { findFirst } },
  }) as NativeCallService;
  await service.currentHostCall(
    { tenantId: "tenant", membershipId: "member", sid: "session" } as never,
    "contact-b",
  );
  expect(findFirst).toHaveBeenCalledWith(
    expect.objectContaining({
      where: {
        tenantId: "tenant",
        hostMembershipId: "member",
        hostSessionId: "session",
        conversationId: "contact-b",
        endedAt: null,
      },
    }),
  );
});
