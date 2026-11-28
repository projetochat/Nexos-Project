const assert = require("node:assert/strict");
const { resolve } = require("/evolution/trixus-native-list-reply.cjs");
const source = {
  key: { id: "MENU-1", remoteJid: "5511999999999@s.whatsapp.net", fromMe: false },
  message: {
    listMessage: {
      sections: [
        { rows: [{ title: "Falar com Atendente", rowId: "support-1", description: "Suporte" }] },
      ],
    },
  },
};
const input = { number: "5511999999999", text: "Falar com Atendente", quoted: { key: source.key } };
const lidSource = {
  ...source,
  key: { ...source.key, remoteJid: "12345@lid", remoteJidAlt: source.key.remoteJid },
};
assert.equal(
  resolve({ ...input, quoted: { key: lidSource.key } }, lidSource, "12345@lid").singleSelectReply
    .selectedRowId,
  "support-1",
);
assert.equal(
  resolve(
    input,
    { ...source, message: { ephemeralMessage: { message: source.message } } },
    source.key.remoteJid,
  ).singleSelectReply.selectedRowId,
  "support-1",
);
assert.throws(() =>
  resolve(
    input,
    {
      ...source,
      message: {
        listMessage: {
          sections: [
            {
              rows: [
                { title: input.text, rowId: "a" },
                { title: input.text, rowId: "b" },
              ],
            },
          ],
        },
      },
    },
    source.key.remoteJid,
  ),
);
const reply = resolve(input, source, source.key.remoteJid);
assert.deepEqual(reply.singleSelectReply, { selectedRowId: "support-1" });
assert.equal(reply.title, input.text);
assert.equal(reply.listType, 1);
for (const [data, original, jid] of [
  [{ ...input, text: "*Atendente:*\n\nFalar com Atendente" }, source, source.key.remoteJid],
  [{ ...input, selectedRowId: "forged" }, source, source.key.remoteJid],
  [input, { ...source, key: { ...source.key, id: "OTHER" } }, source.key.remoteJid],
  [input, source, "5522000000000@s.whatsapp.net"],
  [
    input,
    { ...source, message: { listMessage: { sections: [{ rows: [{ title: input.text }] }] } } },
    source.key.remoteJid,
  ],
])
  assert.throws(() => resolve(data, original, jid));
(async () => {
  const { generateWAMessageFromContent, proto } =
    await import("/evolution/node_modules/baileys/lib/index.js");
  const m = generateWAMessageFromContent(
    source.key.remoteJid,
    { listResponseMessage: reply },
    { userJid: "5511888888888@s.whatsapp.net", quoted: source },
  );
  const decoded = proto.Message.decode(proto.Message.encode(m.message).finish());
  assert.equal(decoded.listResponseMessage.singleSelectReply.selectedRowId, "support-1");
  assert.equal(decoded.listResponseMessage.title, input.text);
  assert.equal(decoded.listResponseMessage.contextInfo.stanzaId, "MENU-1");
  assert(!decoded.conversation);
  assert(m.key.id);
  console.log(
    "PASS: source/option validation, native protobuf rowId/title/context, no text/signature; no network/send",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
