import { it, expect } from "vitest";
import { EvolutionWebhookTranslator } from "./evolution-webhook.translator";

it("preserves a verified business sender name when pushName is absent", () => {
  const result = new EvolutionWebhookTranslator().translate(
    {
      event: "messages.upsert",
      instance: "local",
      data: {
        key: { remoteJid: "5511999990000@s.whatsapp.net", fromMe: false, id: "verified-test" },
        message: { conversation: "Olá" },
        verifiedBizName: "Empresa Exemplo",
      },
    },
    { tenantId: "tenant-a", id: "connection-a" },
  );
  expect(result).toMatchObject({
    kind: "inbound",
    event: {
      sender: { displayName: "Empresa Exemplo" },
      participantName: "Empresa Exemplo",
    },
  });
});
