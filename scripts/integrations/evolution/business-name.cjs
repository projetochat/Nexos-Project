"use strict";
/** Read the account's business-name certificate; never infer names from message text. */
async function resolve(client, jid, api) {
  if (typeof jid !== "string" || !/^\d+@(s\.whatsapp\.net|lid)$/.test(jid)) return null;
  const b = api ?? (await import("baileys"));
  const query = new b.USyncQuery()
    .withContext("background")
    .withMode("full")
    .withUser(new b.USyncUser().withId(jid));
  query.protocols.push({
    name: "business",
    getQueryElement: () => ({
      tag: "business",
      attrs: {},
      content: [{ tag: "verified_name", attrs: {} }],
    }),
    getUserElement: () => null,
    parser(node) {
      const certNode = b.getBinaryNodeChild(node, "verified_name");
      if (!(certNode?.content instanceof Uint8Array) || certNode.content.length > 16384)
        return null;
      try {
        const cert = b.proto.VerifiedNameCertificate.decode(certNode.content);
        const details = b.proto.VerifiedNameCertificate.Details.decode(cert.details);
        const name = details.verifiedName?.trim();
        return name && name.length <= 256 && !/[\u0000-\u001f\u007f]/.test(name) ? name : null;
      } catch {
        return null;
      }
    },
  });
  const response = await client.executeUSyncQuery(query);
  return response?.list?.find((row) => row.id === jid)?.business ?? null;
}
module.exports = { resolve };
