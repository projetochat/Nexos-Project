import { describe, it, expect, vi } from "vitest";
import { MetaMessagingProvider } from "./meta-messaging.provider";
const command = {
  tenantId: "tenant",
  connectionId: "conn",
  conversationId: "conversation",
  messageId: "message",
  providerType: "META_CLOUD",
  recipient: { phone: "5511999999999", normalizedPhone: "5511999999999" },
  content: { type: "TEXT", text: "Olá" },
};
function fixture(age: number, template?: unknown) {
  const client = {
    sendText: vi.fn().mockResolvedValue({ messages: [{ id: "wamid.confirmed" }] }),
    sendTemplate: vi.fn().mockResolvedValue({ messages: [{ id: "wamid.template" }] }),
    uploadMedia: vi.fn(),
    sendMedia: vi.fn(),
  };
  const runtime = {
    db: {
      $queryRaw: vi.fn().mockResolvedValue(template ? [{ request: template }] : []),
      message: {
        findFirst: vi
          .fn()
          .mockResolvedValue(age < 0 ? null : { createdAt: new Date(Date.now() - age) }),
      },
    },
    load: vi
      .fn()
      .mockResolvedValue({ client, binding: { app_key: "app", phone_id: "123456", revision: 2 } }),
  };
  return { client, runtime, provider: new MetaMessagingProvider(runtime as never, {} as never) };
}
describe("Meta dispatch", () => {
  it("rejects freeform outside 24h without contacting Meta", async () => {
    const f = fixture(25 * 3600000);
    await expect(f.provider.send(command as never)).rejects.toMatchObject({
      code: "DELIVERY_REJECTED",
      unknownOutcome: false,
    });
    expect(f.client.sendText).not.toHaveBeenCalled();
  });
  it("sends inside the window and returns the confirmed provider id", async () => {
    const f = fixture(60000);
    await expect(f.provider.send(command as never)).resolves.toMatchObject({
      accepted: true,
      providerMessageId: "wamid.confirmed",
    });
    expect(f.client.sendText).toHaveBeenCalledOnce();
  });
  it("permits a prepared template outside the window", async () => {
    const f = fixture(-1, {
      appKey: "app",
      phoneId: "123456",
      bindingRevision: 2,
      name: "welcome",
      language: "pt_BR",
      components: [],
    });
    await expect(f.provider.send(command as never)).resolves.toMatchObject({
      providerMessageId: "wamid.template",
    });
    expect(f.client.sendText).not.toHaveBeenCalled();
  });
  it("rejects a prepared model after the binding changed", async () => {
    const f = fixture(-1, {
      appKey: "app",
      phoneId: "123456",
      bindingRevision: 1,
      name: "welcome",
      language: "pt_BR",
      components: [],
    });
    await expect(f.provider.send(command as never)).rejects.toMatchObject({
      code: "DELIVERY_REJECTED",
    });
    expect(f.client.sendTemplate).not.toHaveBeenCalled();
  });
  it("rejects groups and quotations from the previous provider", async () => {
    const f = fixture(60000);
    await expect(
      f.provider.send({ ...command, externalChatId: "group@g.us" } as never),
    ).rejects.toThrow("individuais");
    await expect(
      f.provider.send({ ...command, quotedProviderMessageId: "old-evolution-key" } as never),
    ).rejects.toThrow("anterior");
    expect(f.client.sendText).not.toHaveBeenCalled();
  });
});
