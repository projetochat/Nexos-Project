"use strict";
const canonical = (value) =>
  JSON.stringify(
    value && typeof value === "object"
      ? Array.isArray(value)
        ? value.map((v) => JSON.parse(canonical(v)))
        : Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((k) => [k, JSON.parse(canonical(value[k]))]),
          )
      : value,
  );
/** Target selection, authenticated encrypted backup and provider credentials belong to the deployment operator.
 * This routine never invokes inbound processing, automation, sending or conversation lifecycle actions.
 */
async function recover({
  db,
  provider,
  translator,
  tenantIds,
  backup,
  downloadMedia,
  storage,
  apply = false,
  report = () => {},
}) {
  if (
    !Array.isArray(tenantIds) ||
    !tenantIds.length ||
    tenantIds.some((id) => typeof id !== "string" || !id)
  )
    throw Error("EXPLICIT_TENANT_SCOPE_REQUIRED");
  if (apply && typeof backup !== "function") throw Error("AUTHENTICATED_BACKUP_REQUIRED");
  let cursor;
  const totals = {
    inspected: 0,
    repaired: 0,
    alreadyCorrect: 0,
    notInteractive: 0,
    unavailable: 0,
    conflicts: 0,
  };
  for (;;) {
    const rows = await db.message.findMany({
      where: {
        tenantId: { in: tenantIds },
        direction: "INBOUND",
        providerMessageId: { not: null },
      },
      include: { conversation: { include: { connection: true } } },
      orderBy: { id: "asc" },
      take: 50,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (!rows.length) break;
    for (const old of rows) {
      totals.inspected++;
      let media;
      try {
        const connection = old.conversation.connection;
        if (connection.tenantId !== old.tenantId || old.conversation.tenantId !== old.tenantId)
          throw Error("TENANT_MISMATCH");
        const origin = old.externalIdentityOrigin
          ? await db.messageExternalOrigin.findUnique({
              where: {
                tenantId_originId: { tenantId: old.tenantId, originId: old.externalIdentityOrigin },
              },
            })
          : null;
        const instance = origin?.externalReference ?? connection.externalReference;
        const records = await provider.findMessages({
          instanceName: instance,
          messageId: old.providerMessageId,
          page: 1,
          pageSize: 10,
        });
        const record = records.find(
          (row) =>
            row.key?.id === old.providerMessageId &&
            row.key?.fromMe === false &&
            [row.key.remoteJid, row.key.remoteJidAlt].includes(old.providerChatId),
        );
        if (!record) {
          totals.unavailable++;
          report({ id: old.id, status: "unavailable" });
          continue;
        }
        const translated = translator.translate(
          { event: "messages.upsert", instance, data: record },
          { tenantId: old.tenantId, id: old.connectionId },
        );
        if (translated.kind !== "inbound" || !translated.event.interactive) {
          totals.notInteractive++;
          continue;
        }
        const event = translated.event;
        const interactiveData = {
          ...(old.interactiveData && typeof old.interactiveData === "object"
            ? old.interactiveData
            : {}),
          ...event.interactive,
        };
        if (
          canonical(old.interactiveData) === canonical(interactiveData) &&
          (!event.media || old.mediaStorageKey)
        ) {
          totals.alreadyCorrect++;
          continue;
        }
        if (!apply) {
          report({ id: old.id, status: "eligible" });
          continue;
        }
        await backup({ message: old, providerRecord: record });
        if (event.media && !old.mediaStorageKey) {
          media = await downloadMedia(event, old.conversationId, instance);
          if (!media) throw Error("ORIGINAL_MEDIA_UNAVAILABLE");
        }
        const data = {
          interactiveData,
          ...(media
            ? {
                type: event.type,
                mediaStorageKey: media.objectKey,
                mediaMimeType: media.mimeType,
                mediaFileName: media.fileName,
                mediaSize: media.sizeBytes,
                mediaChecksum: media.checksum,
                mediaState: "READY",
              }
            : {}),
        };
        const result = await db.message.updateMany({
          where: {
            id: old.id,
            tenantId: old.tenantId,
            connectionId: old.connectionId,
            providerMessageId: old.providerMessageId,
            updatedAt: old.updatedAt,
          },
          data,
        });
        if (result.count !== 1) {
          totals.conflicts++;
          throw Error("MESSAGE_CHANGED");
        }
        totals.repaired++;
        report({ id: old.id, status: "repaired" });
      } catch (error) {
        if (
          media &&
          !(await db.message.count({
            where: { tenantId: old.tenantId, mediaStorageKey: media.objectKey },
          }))
        )
          await storage.deleteObject(media.objectKey);
        if (error.message !== "MESSAGE_CHANGED") totals.unavailable++;
        report({
          id: old.id,
          status: error.message === "MESSAGE_CHANGED" ? "conflict" : "unavailable",
        });
      }
    }
    cursor = rows.at(-1).id;
  }
  return totals;
}
module.exports = { recover, canonical };
