import { expect, it } from "vitest";
import { connectionReference, formatChannelReference } from "./connection-reference";
it("uses the WhatsApp number independently of display-name edits and provider keys", () => {
  const connection = {
    id: "abcdefgh-1234",
    tenantId: "tenant01-5678",
    ownerPhoneNormalized: "556281147652",
    name: "Antigo",
  };
  expect(connectionReference(connection)).toBe("tenant01-556281147652-abcdefgh");
  const renamed = { ...connection, name: "Novo" };
  expect(connectionReference(renamed)).toBe(connectionReference(connection));
  expect(connectionReference({ ...connection, ownerPhoneNormalized: null })).toBe(
    "tenant01-abcdefgh",
  );
});

it("uses channel, number and creation minute in Brasilia for new WhatsApp connections", () => {
  const value = {
    id: "uuid",
    tenantId: "tenant",
    referenceFormatVersion: 2,
    ownerPhoneNormalized: "+55 (62) 9617-1414",
    createdAt: new Date("2026-11-27T18:44:59Z"),
  };
  expect(connectionReference(value)).toBe("wts-556296171414-202611271544");
  expect(connectionReference({ ...value, ownerPhoneNormalized: null })).toBe("Aguardando conexão");
  expect(connectionReference({ ...value, referenceFormatVersion: 1 })).toBe(
    "tenant-556296171414-uuid",
  );
});
it.each([
  ["ig", "@Usuario", "ig-usuario-202611271544"],
  ["tg", "@Usuario", "tg-usuario-202611271544"],
  ["webchat", "visitor-1", "Webchat-visitor-1-202611271544"],
] as const)("reserves the %s channel format", (type, identity, expected) => {
  expect(formatChannelReference(type, identity, "2026-11-27T18:44:00Z")).toBe(expected);
});
it("keeps the creation timestamp stable after a number is learned", () => {
  const date = "2026-11-28T02:59:00Z";
  expect(formatChannelReference("wts", null, date)).toBe("Aguardando conexão");
  expect(formatChannelReference("wts", "556296171414", date)).toBe("wts-556296171414-202611272359");
});
