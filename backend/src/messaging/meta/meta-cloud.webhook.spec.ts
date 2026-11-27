import { describe, it, expect } from "vitest";
import { translateMetaWebhook } from "./meta-cloud.webhook";
const binding = {
  tenantId: "tenant-a",
  connectionId: "connection-a",
  phoneNumberId: "1234567",
  wabaId: "12345678",
};
const event = (messages: Record<string, unknown>[]) => ({
  object: "whatsapp_business_account",
  entry: [
    {
      id: binding.wabaId,
      changes: [
        {
          field: "messages",
          value: {
            metadata: { phone_number_id: binding.phoneNumberId },
            messages,
            contacts: [{ wa_id: "5511999999999", profile: { name: "Synthetic" } }],
          },
        },
      ],
    },
  ],
});
describe("Meta translation", () => {
  it("normalizes text and choice replies using only the saved tenant binding", () => {
    const r = translateMetaWebhook(
      event([
        {
          id: "wamid-1",
          from: "5511999999999",
          timestamp: "1795478400",
          type: "interactive",
          interactive: { button_reply: { id: "yes", title: "Sim" } },
        },
      ]),
      binding,
    );
    expect(r.messages[0]).toMatchObject({
      tenantId: "tenant-a",
      connectionId: "connection-a",
      content: "Sim",
      externalMessageId: "wamid-1",
      fromMe: false,
    });
  });
  it("rejects a validly shaped webhook for another WABA or number", () => {
    const a = event([]);
    a.entry[0].id = "other";
    expect(() => translateMetaWebhook(a, binding)).toThrow("WABA");
    const b = event([]);
    b.entry[0].changes[0].value.metadata.phone_number_id = "other";
    expect(() => translateMetaWebhook(b, binding)).toThrow("Número");
  });
  it("does not treat an incoming reaction as an agent response", () =>
    expect(
      translateMetaWebhook(
        event([
          {
            id: "r",
            from: "5511999999999",
            timestamp: "1795478400",
            type: "reaction",
            reaction: { emoji: "👍", message_id: "old" },
          },
        ]),
        binding,
      ).messages,
    ).toEqual([]));
  it("retains media as media and requests authenticated acquisition", () => {
    const r = translateMetaWebhook(
      event([
        {
          id: "image-1",
          from: "5511999999999",
          timestamp: "1795478400",
          type: "image",
          image: { id: "123456789", mime_type: "image/jpeg", caption: "Arquivo" },
        },
      ]),
      binding,
    );
    expect(r.messages[0]).toMatchObject({
      type: "IMAGE",
      content: "Arquivo",
      metadata: { mediaRef: "123456789" },
      media: { mimetype: "image/jpeg" },
    });
  });
  it("emits an external reaction fact without manufacturing an outbound response", () => {
    const r = translateMetaWebhook(
      event([
        {
          id: "r",
          from: "5511999999999",
          timestamp: "1795478400",
          type: "reaction",
          reaction: { emoji: "👍", message_id: "old" },
        },
      ]),
      binding,
    );
    expect(r.messages).toEqual([]);
    expect(r.reactions[0]).toMatchObject({
      providerMessageId: "old",
      emoji: "👍",
      actorExternalId: "5511999999999",
    });
  });
});
