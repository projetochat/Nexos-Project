import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
export const serviceDataOwnership = JSON.parse(
  readFileSync(new URL("./service-data-ownership.json", import.meta.url), "utf8"),
);
const root = resolve(fileURLToPath(new URL("../../", import.meta.url)));
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
/** Prevent capability expansion without an explicit review. This is not SQL row isolation. */
export function assertServiceDataBoundary(service, contract = serviceDataOwnership) {
  const entry = contract.profiles[service];
  if (!entry) throw Error("DATA_OWNER_PROFILE_REQUIRED");
  const schema = readFileSync(resolve(root, "backend/prisma/schema.prisma"));
  const models = [...schema.toString().matchAll(/^\s*model\s+(\w+)\s*\{/gm)].map(
    (match) => match[1],
  );
  const declarations = contract.tables ?? [];
  if (
    declarations.length !== models.length ||
    new Set(declarations.map((row) => row.model)).size !== models.length ||
    new Set(declarations.map((row) => row.table)).size !== models.length ||
    models.some(
      (model) =>
        !declarations.some(
          (row) =>
            row.model === model &&
            typeof row.logicalOwner === "string" &&
            row.logicalOwner.length > 0 &&
            !row.logicalOwner.endsWith("-review"),
        ),
    )
  )
    throw Error("COMPLETE_DATA_OWNERSHIP_REQUIRED");
  if (sha(schema) !== contract.schemaSha256) throw Error("DATA_OWNERSHIP_SCHEMA_REVIEW_REQUIRED");
  if (!/^scripts\/architecture\/[a-z0-9-]+\.json$/.test(entry.file))
    throw Error("DATA_PROFILE_PATH_INVALID");
  let profile = JSON.parse(readFileSync(resolve(root, entry.file), "utf8"));
  for (const key of entry.pointer.split("/").slice(1)) profile = profile[key];
  if (
    (profile.tables ?? []).some((row) => !declarations.some((owner) => owner.table === row.table))
  )
    throw Error("PROFILE_TABLE_OWNER_REQUIRED");
  // Additional SQL namespaces are inventoried separately from the unchanged Prisma models.
  for (const table of profile.sqlTables ?? []) {
    const namespace = (contract.sqlNamespaces ?? []).find(
      (x) =>
        x.schema === table.schema &&
        x.tables.includes(table.table) &&
        (x.logicalOwner === service ||
          (x.lifecycleConsumers?.includes(service) &&
            table.purpose === "existing-explicit-tenant-deletion") ||
          (x.runtimeConsumers?.includes(service) && table.purpose === "chat-bot-runtime") ||
          (x.schema === "trixus_chat_workspace" &&
            x.logicalOwner === "chat" &&
            x.runtimeConsumers?.includes(service) &&
            service === "chat-inactivity" &&
            table.table === "history_retention" &&
            table.purpose === "closed-history-retention") ||
          (x.schema === "trixus_chat_workspace" &&
            x.logicalOwner === "chat" &&
            x.runtimeConsumers?.includes(service) &&
            service === "chat-inactivity" &&
            ["message_content_retention", "audio_transcriptions"].includes(table.table) &&
            table.purpose === "selective-history-content") ||
          (x.schema === "trixus_chat_workspace" &&
            x.logicalOwner === "chat" &&
            x.runtimeConsumers?.includes(service) &&
            service === "chat-inactivity" &&
            ["group_call_transcripts", "group_call_participants"].includes(table.table) &&
            table.purpose === "native-group-calls" &&
            Object.keys(table.grants).every((g) => g === "SELECT")) ||
          (x.schema === "trixus_chat_workspace" &&
            x.logicalOwner === "chat" &&
            x.runtimeConsumers?.includes(service) &&
            service === "chat-inactivity" &&
            table.table === "call_transcription_chunks" &&
            table.purpose === "participant-consented-call-transcription" &&
            Object.keys(table.grants).every((g) => g === "SELECT")) ||
          (x.schema === "trixus_meta_cloud" &&
            x.logicalOwner === "chat" &&
            x.runtimeConsumers?.includes(service) &&
            ["evolution-ingress", "chat-outbound"].includes(service) &&
            table.purpose === "official-meta-messaging")),
    );
    if (
      !namespace ||
      !namespace.tables.includes(table.table) ||
      table.logicalOwner !== namespace.logicalOwner
    )
      throw Error("SQL_NAMESPACE_OWNER_REQUIRED");
    if (
      !/^backend\/prisma\/migrations\/[a-z0-9_]+\/migration\.sql$/.test(namespace.migration.file) ||
      sha(readFileSync(resolve(root, namespace.migration.file))) !== namespace.migration.sha256
    )
      throw Error("SQL_NAMESPACE_MIGRATION_REVIEW_REQUIRED");
  }
  if (sha(JSON.stringify(profile)) !== entry.sha256)
    throw Error("DATA_PROFILE_CAPABILITY_REVIEW_REQUIRED");
  return {
    service,
    profile: entry.profile,
    logicalOwnershipOnly: true,
    closureEligible: contract.closureEligible,
  };
}
export function assertIndependentDataClosure(contract = serviceDataOwnership) {
  if (contract.closureEligible !== true || contract.residualCrossDomainFlowGroups !== 0)
    throw Error("CROSS_DOMAIN_DATA_CLOSURE_INCOMPLETE");
}
