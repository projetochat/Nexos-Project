import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const files = {
  api: "src/lib/trixus-api.ts",
  page: "src/modules/tickets/page.tsx",
  controller: "backend/src/tickets/tickets.controller.ts",
  service: "backend/src/tickets/tickets.service.ts",
  localStorage: "backend/src/tickets/storage/local-private-storage.provider.ts",
  r2Storage: "backend/src/tickets/storage/r2-storage.provider.ts",
  storageModule: "backend/src/tickets/storage/storage.module.ts",
  environment: "backend/src/config/environment.ts",
};

const contents = Object.fromEntries(
  Object.entries(files).map(([key, file]) => [key, readFileSync(resolve(root, file), "utf8")]),
);

const failures = [];

expectAbsent("runtime ticket API/page", `${contents.api}\n${contents.page}`, [
  [/attachments\/init/, "legacy attachment init runtime path"],
  [/attachments\/[^"`']+\/complete/, "legacy attachment complete runtime path"],
  [/contentBase64|arrayBufferToBase64/, "legacy base64 upload runtime"],
]);

expectPresent("backend controller", contents.controller, [
  [/@Post\(":id\/attachments"\)/, "binary attachment upload endpoint"],
  [
    /@Post\(":id\/attachments"\)[\s\S]{0,240}@RequirePermissions\("tickets\.update"\)/,
    "upload permission enforcement",
  ],
  [/@Get\(":id\/attachments\/:attachmentId\/inline"\)/, "inline preview endpoint"],
  [/@Get\(":id\/attachments\/:attachmentId\/download"\)/, "download endpoint"],
  [/@Delete\(":id\/attachments\/:attachmentId"\)/, "delete endpoint"],
  [
    /@Delete\(":id\/attachments\/:attachmentId"\)[\s\S]{0,240}@RequirePermissions\("tickets\.update"\)/,
    "delete permission enforcement",
  ],
]);

expectPresent("backend service", contents.service, [
  [/ATTACHMENT_OBJECT_MISSING/, "missing private object guard"],
  [/ATTACHMENT_MIME_NOT_ALLOWED/, "MIME allowlist guard"],
  [/ATTACHMENT_TOO_LARGE/, "size limit guard"],
]);

expectPresent("local private storage provider", contents.localStorage, [
  [/readonly provider = "local"/, "local provider identity"],
  [/STORAGE_SIZE_MISMATCH/, "upload size validation"],
  [/STORAGE_OBJECT_KEY_INVALID/, "object key traversal protection"],
  [/flag: "wx"/, "exclusive initial object creation"],
]);

expectPresent("R2 storage provider boundary", contents.r2Storage, [
  [/return \{ ok: false \}/, "R2 unavailable readiness until network operations exist"],
  [/Upload direto para R2 deve ser confirmado por metadata/, "R2 upload limitation"],
  [/Download R2 indisponivel nesta instalacao/, "R2 download limitation"],
]);

expectPresent("storage provider selection", contents.storageModule, [
  [/TRIXUS_STORAGE_PROVIDER === "r2" \? r2 : local/, "explicit local/R2 provider selection"],
]);

expectPresent("storage environment validation", contents.environment, [
  [/\["local", "r2"\]\.includes\(storageProvider\)/, "provider allowlist"],
  [/TRIXUS_STORAGE_LOCAL_PATH is required for local storage/, "required local storage path"],
  [/TRIXUS_STORAGE_LOCAL_PATH must be an absolute path/, "absolute local storage path"],
]);

if (failures.length > 0) {
  console.error("PRC-04 ticket/storage contract failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log("PRC-04 ticket/storage contract passed");

function expectAbsent(label, value, checks) {
  for (const [pattern, reason] of checks) {
    if (pattern.test(value)) failures.push(`${label}: found ${reason}`);
  }
}

function expectPresent(label, value, checks) {
  for (const [pattern, reason] of checks) {
    if (!pattern.test(value)) failures.push(`${label}: missing ${reason}`);
  }
}
