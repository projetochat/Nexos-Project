import { it, expect } from "vitest";
import recovery from "../../../scripts/maintenance/recover-interactive-messages.cjs";
const old = {
  id: "m",
  tenantId: "t",
  connectionId: "c",
  conversationId: "v",
  providerMessageId: "p",
  providerChatId: "5511@s.whatsapp.net",
  updatedAt: new Date(),
  interactiveData: null,
  content: "preserved",
  status: "DELIVERED",
  conversation: {
    tenantId: "t",
    status: "CLOSED",
    connection: { tenantId: "t", externalReference: "instance" },
  },
};
function fixture() {
  const updates = [];
  let pages = 0;
  return {
    updates,
    db: {
      message: {
        findMany: async () => (pages++ ? [] : [old]),
        updateMany: async (x) => {
          updates.push(x);
          return { count: 1 };
        },
        count: async () => 0,
      },
    },
    provider: {
      findMessages: async () => [
        { key: { id: "p", fromMe: false, remoteJid: "5511@s.whatsapp.net" } },
      ],
    },
    translator: {
      translate: () => ({
        kind: "inbound",
        event: {
          interactive: {
            kind: "quick-reply",
            options: [{ text: "Termo", url: "https://example.com" }],
          },
        },
      }),
    },
    tenantIds: ["t"],
    backup: async () => {},
    storage: { deleteObject: async () => {} },
    downloadMedia: async () => null,
  };
}
it("repairs closed history using exact identity and updates presentation fields only", async () => {
  const x = fixture();
  const totals = await recovery.recover({ ...x, apply: true });
  expect(totals.repaired).toBe(1);
  expect(Object.keys(x.updates[0].data)).toEqual(["interactiveData"]);
  expect(x.updates[0].where).toMatchObject({ id: "m", tenantId: "t", updatedAt: old.updatedAt });
});
it("requires protected backup and explicit tenant selection", async () => {
  await expect(recovery.recover({ ...fixture(), tenantIds: [] })).rejects.toThrow(
    "EXPLICIT_TENANT_SCOPE_REQUIRED",
  );
  await expect(recovery.recover({ ...fixture(), apply: true, backup: null })).rejects.toThrow(
    "AUTHENTICATED_BACKUP_REQUIRED",
  );
});
it("does not mutate when source identity differs", async () => {
  const x = fixture();
  x.provider.findMessages = async () => [
    { key: { id: "different", fromMe: false, remoteJid: "5511@s.whatsapp.net" } },
  ];
  expect((await recovery.recover({ ...x, apply: true })).unavailable).toBe(1);
  expect(x.updates).toHaveLength(0);
});
it("canonical comparison is independent of object-key order", () => {
  expect(recovery.canonical({ b: 2, a: 1 })).toBe(recovery.canonical({ a: 1, b: 2 }));
});
