/** Shared transactional email frame. bodyHtml must be composed by trusted templates with escaped data. */
export function escapeEmailHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!,
  );
}
export function brandedEmail(input: {
  category: string;
  title: string;
  bodyHtml: string;
  logoUrl?: string | null;
  note?: string;
  baseUrl?: string;
}): string {
  const configuredBase =
    input.baseUrl ||
    process.env.TRIXUS_PUBLIC_APP_URL ||
    process.env.TRIXUS_TENANT_APP_URL ||
    "http://localhost:3000/";
  let base = "";
  try {
    const url = new URL(configuredBase);
    if (["http:", "https:"].includes(url.protocol)) base = url.origin + "/";
  } catch {
    // An invalid configured URL must not be embedded in an email.
  }
  const escape = escapeEmailHtml;
  const safeLogo =
    input.logoUrl && /^(?:https?:\/\/|cid:)/i.test(input.logoUrl) ? input.logoUrl : null;
  const logo = safeLogo
    ? `<img src="${escape(safeLogo)}" alt="TRIXUS" width="180" style="display:block;width:180px;max-width:100%;height:auto;border:0">`
    : '<div style="font-size:30px;font-weight:bold;letter-spacing:5px;color:#15213d">TRIXUS</div>';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#eef5ff;font-family:Arial,Helvetica,sans-serif;color:#15213d"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#eef5ff"><tr><td align="center" style="padding:36px 16px"><table role="presentation" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px"><tr><td align="center" style="padding:0 0 24px">${logo}</td></tr><tr><td style="height:6px;background:#275ef5"></td></tr><tr><td style="padding:32px;background:#fff;border-radius:0 0 16px 16px"><p style="margin:0 0 12px;color:#087eac;font-size:12px;font-weight:bold;letter-spacing:1px">${escape(input.category)}</p><h1 style="margin:0 0 20px;font-size:25px;line-height:1.3">${escape(input.title)}</h1><div style="font-size:15px;line-height:1.7;overflow-wrap:anywhere">${input.bodyHtml}</div>${input.note ? `<p style="margin:24px 0 0;font-size:12px;color:#64748b;line-height:1.6">${escape(input.note)}</p>` : ""}</td></tr><tr><td align="center" style="padding:22px;font-size:12px;color:#64748b">TRIXUS · Soluções que conectam${base ? `<br><span style="display:inline-block;margin-top:8px">Base: ${escape(base)}</span>` : ""}</td></tr></table></td></tr></table></body></html>`;
}
export function emailDetailPanel(rows: Array<[string, string]>): string {
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f1f6ff;border-radius:10px;margin:20px 0"><tr><td style="padding:16px;font-size:12px;line-height:1.8;word-break:break-word">${rows.map(([label, value]) => `<strong>${escapeEmailHtml(label)}:</strong> ${escapeEmailHtml(value)}`).join("<br>")}</td></tr></table>`;
}
export function emailAction(label: string, url: string): string {
  // Links originate in existing invitation workflows; never turn unsafe schemes into clickable actions.
  if (!/^https?:\/\//i.test(url))
    return `<p>${escapeEmailHtml(label)}: ${escapeEmailHtml(url)}</p>`;
  return `<p style="margin:26px 0"><a href="${escapeEmailHtml(url)}" style="display:inline-block;padding:12px 22px;border-radius:8px;background:#275ef5;color:#fff;font-weight:bold;text-decoration:none">${escapeEmailHtml(label)}</a></p>`;
}
