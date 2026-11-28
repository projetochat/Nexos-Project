"use strict";
function need(value, code) {
  if (!value) throw new Error(code);
}
function unwrap(value) {
  for (let depth = 0; depth < 8 && value && typeof value === "object"; depth++) {
    if (value.listMessage) return value.listMessage;
    value =
      value.ephemeralMessage?.message ??
      value.viewOnceMessage?.message ??
      value.viewOnceMessageV2?.message ??
      value.viewOnceMessageV2Extension?.message ??
      value.documentWithCaptionMessage?.message;
  }
  return null;
}
function resolve(input, original, recipientJid) {
  need(
    input &&
      typeof input.number === "string" &&
      typeof input.text === "string" &&
      input.text.length > 0 &&
      input.text.length <= 200,
    "LIST_REPLY_INVALID_INPUT",
  );
  const key = input.quoted?.key;
  need(
    key &&
      typeof key.id === "string" &&
      key.id.length > 0 &&
      key.id.length <= 200 &&
      key.fromMe === false,
    "LIST_REPLY_SOURCE_REQUIRED",
  );
  need(original?.key?.id === key.id && original.key.fromMe === false, "LIST_REPLY_SOURCE_MISSING");
  need(
    typeof recipientJid === "string" &&
      !recipientJid.endsWith("@g.us") &&
      [original.key.remoteJid, original.key.remoteJidAlt].includes(recipientJid),
    "LIST_REPLY_RECIPIENT_MISMATCH",
  );
  need(
    [original.key.remoteJid, original.key.remoteJidAlt].includes(key.remoteJid),
    "LIST_REPLY_SOURCE_CHAT_MISMATCH",
  );
  const menu = unwrap(original.message);
  need(menu && Array.isArray(menu.sections), "LIST_REPLY_SOURCE_NOT_LIST");
  const rows = menu.sections.flatMap((section) =>
    Array.isArray(section.rows) ? section.rows : [],
  );
  const matches = rows.filter(
    (row) =>
      row.title === input.text &&
      (input.selectedRowId == null || row.rowId === input.selectedRowId),
  );
  need(matches.length === 1, "LIST_REPLY_OPTION_INVALID_OR_AMBIGUOUS");
  const row = matches[0];
  need(
    typeof row.rowId === "string" && row.rowId.length > 0 && row.rowId.length <= 1024,
    "LIST_REPLY_ROW_ID_MISSING",
  );
  return {
    title: row.title,
    listType: 1,
    singleSelectReply: { selectedRowId: row.rowId },
    ...(typeof row.description === "string" ? { description: row.description } : {}),
  };
}
module.exports = { resolve };
