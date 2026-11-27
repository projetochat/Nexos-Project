import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { verifyRuntimeArtifact } from "../../backend/scripts/service-runtime-launcher.mjs";
import { verifyUiArtifact } from "./ui-release-store.mjs";
import { publicRuntimeKeys, validatePublicRuntime } from "./public-runtime-contract.mjs";
const sha = (value) => createHash("sha256").update(value).digest("hex");
/** Per-domain pipeline records. These functions have no deployment, migration or remote-write capability. */
export function releaseEnvelope({ kind, directory, imageDigest }) {
  if (!["backend", "ui-module", "ui-host", "ui-host-server"].includes(kind))
    throw Error("EXPLICIT_RELEASE_KIND_REQUIRED");
  const manifest =
    kind === "backend"
      ? verifyRuntimeArtifact(resolve(directory))
      : verifyUiArtifact(resolve(directory), kind);
  if (kind === "backend" && !/^sha256:[a-f0-9]{64}$/.test(imageDigest ?? ""))
    throw Error("VERIFIED_IMMUTABLE_IMAGE_REQUIRED");
  const result = {
    schemaVersion: 1,
    activationApproved: false,
    kind,
    id: kind === "backend" ? manifest.service : manifest.id,
    artifactId:
      kind === "backend"
        ? sha(readFileSync(resolve(directory, "artifact-manifest.json")))
        : manifest.artifactId,
    ...(imageDigest ? { imageDigest } : {}),
    ...(manifest.bundleId ? { bundleId: manifest.bundleId } : {}),
    ...(kind === "backend"
      ? {
          schemaSha256: manifest.schemaSha256,
          migrationSetFingerprint: manifest.migrationSetFingerprint,
        }
      : {}),
    lockSha256: kind === "backend" ? manifest.dependencyProvenance.lockSha256 : manifest.lockSha256,
  };
  return Object.freeze({ ...result, envelopeId: sha(JSON.stringify(result)) });
}
export function promotionRecord(envelope, { environment, publicConfig, previousProof }) {
  const { envelopeId, ...content } = envelope ?? {};
  if (
    envelopeId !== sha(JSON.stringify(content)) ||
    content.activationApproved !== false ||
    content.schemaVersion !== 1 ||
    !["synthetic-hml", "synthetic-production"].includes(environment)
  )
    throw Error("VERIFIED_LOCAL_ENVELOPE_REQUIRED");
  if (environment === "synthetic-production") {
    const { receiptSha256, ...prior } = previousProof ?? {};
    if (
      receiptSha256 !== sha(JSON.stringify(prior)) ||
      prior.schemaVersion !== 1 ||
      prior.activationApproved !== false ||
      prior.deploymentExecuted !== false
    )
      throw Error("VERIFIED_HML_RECORD_REQUIRED");
  }
  if (
    environment === "synthetic-production" &&
    (!previousProof ||
      previousProof.environment !== "synthetic-hml" ||
      previousProof.envelopeId !== envelopeId ||
      previousProof.artifactId !== content.artifactId ||
      previousProof.imageDigest !== content.imageDigest)
  )
    throw Error("SAME_HML_ARTIFACT_REQUIRED");
  const config = publicConfig ? validatePublicRuntime(publicConfig) : undefined;
  if (
    config &&
    config.configId !==
      sha(
        JSON.stringify(
          Object.fromEntries(publicRuntimeKeys.map((key) => [key, config.values[key]])),
        ),
      )
  )
    throw Error("PUBLIC_CONFIG_CHECKSUM_MISMATCH");
  if (
    content.kind !== "backend" &&
    (!config || (content.bundleId && config.bundleId !== content.bundleId))
  )
    throw Error("MATCHING_UI_PUBLIC_CONFIGURATION_REQUIRED");
  const record = {
    schemaVersion: 1,
    activationApproved: false,
    environment,
    envelopeId,
    artifactId: content.artifactId,
    ...(content.imageDigest ? { imageDigest: content.imageDigest } : {}),
    ...(config ? { publicConfig: config } : {}),
    migrationExecutor: "single-release-executor",
    deploymentExecuted: false,
  };
  return Object.freeze({ ...record, receiptSha256: sha(JSON.stringify(record)) });
}

// Offline CLI for one already-built domain. Its output is a review record, never a deployment.
if (process.argv[1] && resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const { mkdirSync, renameSync, rmSync, existsSync, writeFileSync } = await import("node:fs");
  const { randomUUID } = await import("node:crypto");
  const { assertUiPathHasNoLinks } = await import("./ui-release-store.mjs");
  const [inputFile, target] = process.argv.slice(2);
  if (!inputFile || !target) throw Error("EXPLICIT_LOCAL_RELEASE_INPUT_AND_NEW_OUTPUT_REQUIRED");
  const destination = resolve(target);
  const allowed = [resolve(".task-backups"), resolve(".release-artifacts")];
  assertUiPathHasNoLinks(destination);
  if (!allowed.some((root) => destination.startsWith(root + "/")) || existsSync(destination))
    throw Error("NEW_LOCAL_RELEASE_RECORD_DIRECTORY_REQUIRED");
  const input = JSON.parse(readFileSync(inputFile, "utf8"));
  const envelope = releaseEnvelope(input);
  if (input.kind === "backend") {
    const proof = input.imageProof;
    if (
      !proof ||
      proof.service !== envelope.id ||
      proof.imageId !== envelope.imageDigest ||
      proof.artifactManifestSha256 !== envelope.artifactId ||
      proof.verification?.databaseConnected !== false ||
      !proof.nativeSmoke?.prismaEngine ||
      !(proof.nativeSmoke?.ffmpegBytes > 100)
    )
      throw Error("MATCHING_LOCAL_IMAGE_PROOF_REQUIRED");
  }
  const hml = promotionRecord(envelope, {
    environment: "synthetic-hml",
    publicConfig: input.publicConfigs?.hml,
  });
  const production = promotionRecord(envelope, {
    environment: "synthetic-production",
    publicConfig: input.publicConfigs?.production,
    previousProof: hml,
  });
  const staging = destination + ".building-" + randomUUID();
  mkdirSync(staging, { recursive: true });
  try {
    for (const [name, value] of Object.entries({ envelope, hml, production }))
      writeFileSync(resolve(staging, name + ".json"), JSON.stringify(value, null, 2) + "\n", {
        flag: "wx",
      });
    renameSync(staging, destination);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
  process.stdout.write(
    JSON.stringify({
      id: envelope.id,
      envelopeId: envelope.envelopeId,
      deploymentExecuted: false,
    }) + "\n",
  );
}
