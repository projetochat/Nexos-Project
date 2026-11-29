import { createHash } from "node:crypto";
import {
  constants,
  closeSync,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  readdirSync,
} from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const privateSettings = new Set([
  "DATABASE_URL",
  "TRIXUS_PROCESSOR_OWNERSHIP_DATABASE_URL",
  "REDIS_URL",
  "JWT_SECRET",
  "JWT_REFRESH_SECRET",
  "TRIXUS_JWT_PRIVATE_KEY",
  "TRIXUS_JWT_PUBLIC_KEY",
  "TRIXUS_JWT_PUBLIC_KEY_RING",
  "TRIXUS_REFRESH_KEY_RING",
  "TRIXUS_REALTIME_BRIDGE_SECRET",
  "TRIXUS_TICKET_EVENT_BRIDGE_SECRET",
  "TRIXUS_DIRECTORY_BRIDGE_SECRET",
  "TRIXUS_TICKETS_DELIVERY_KEYS_JSON",
  "TASKS_SMTP_ENCRYPTION_KEY",
  "AI_CREDENTIALS_ENCRYPTION_KEY",
  "TRIXUS_CALLS_TURN_SECRET",
  "TRIXUS_CALLS_SFU_KEY",
  "TRIXUS_CALLS_SFU_SECRET",
  "TRIXUS_CALLS_MEDIA_GATEWAY_SECRET",
  "META_CREDENTIALS_ENCRYPTION_KEY",
  "EVOLUTION_API_KEY",
  "EVOLUTION_WEBHOOK_SECRET",
  "RESEND_API_KEY",
  "TRIXUS_METRICS_TOKEN",
  "TRIXUS_LOGIN_METRICS_KEY",
  "TRIXUS_LOGIN_METRICS_PEERS_JSON",
]);
export function verifyRuntimeArtifact(root) {
  const read = (name) => {
    if (
      typeof name !== "string" ||
      name.split("/").some((part) => !part || part === "." || part === "..") ||
      name.includes("\\")
    )
      throw Error("INVALID_RUNTIME_FILE");
    const path = resolve(root, name);
    if (!path.startsWith(resolve(root) + sep)) throw Error("INVALID_RUNTIME_FILE");
    for (let parent = dirname(path); parent.startsWith(resolve(root)); parent = dirname(parent)) {
      if (lstatSync(parent).isSymbolicLink()) throw Error("RUNTIME_SYMLINK");
      if (parent === resolve(root)) break;
    }
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      if (!fstatSync(fd).isFile()) throw Error("NON_REGULAR_RUNTIME_FILE");
      return readFileSync(fd);
    } finally {
      closeSync(fd);
    }
  };
  const manifest = JSON.parse(read("artifact-manifest.json"));
  if (
    manifest.schemaVersion !== 1 ||
    manifest.activationApproved !== false ||
    !Array.isArray(manifest.checksums) ||
    !manifest.checksums.length ||
    !/^[a-z][a-z0-9-]{1,40}$/.test(manifest.service ?? "") ||
    !/^(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]+\.js$/.test(manifest.entry ?? "")
  )
    throw Error("INVALID_PREPARED_RUNTIME_MANIFEST");
  const paths = new Set();
  for (const file of manifest.checksums) {
    if (paths.has(file.path) || !/^[a-f0-9]{64}$/.test(file.sha256))
      throw Error("INVALID_RUNTIME_CHECKSUM_SET");
    paths.add(file.path);
    if (createHash("sha256").update(read(file.path)).digest("hex") !== file.sha256)
      throw Error("RUNTIME_CHECKSUM_MISMATCH");
  }
  if (!paths.has(manifest.entry) || !paths.has("runtime-launcher.mjs"))
    throw Error("RUNTIME_ENTRY_NOT_CHECKSUMMED");
  const actual = new Set(["artifact-manifest.json"]);
  const visit = (folder, prefix = "") => {
    for (const item of readdirSync(folder, { withFileTypes: true })) {
      if (item.isSymbolicLink()) throw Error("RUNTIME_SYMLINK");
      const name = prefix + item.name;
      if (item.isDirectory()) visit(resolve(folder, item.name), name + "/");
      else if (item.isFile()) actual.add(name);
      else throw Error("NON_REGULAR_RUNTIME_FILE");
    }
  };
  visit(resolve(root));
  if (
    actual.size !== paths.size + 1 ||
    [...actual].some((name) => name !== "artifact-manifest.json" && !paths.has(name))
  )
    throw Error("RUNTIME_FILE_SET_MISMATCH");
  return manifest;
}
export function runtimeEnvironment(manifest, environment, secretRoot = "/run/secrets") {
  const env = { ...environment };
  if (env.TRIXUS_SERVICE_NAME && env.TRIXUS_SERVICE_NAME !== manifest.service)
    throw Error("RUNTIME_SERVICE_IDENTITY_MISMATCH");
  env.TRIXUS_SERVICE_NAME = manifest.service;
  if (env.TRIXUS_SECRET_FILES) {
    const files = JSON.parse(env.TRIXUS_SECRET_FILES);
    if (!files || typeof files !== "object" || Array.isArray(files))
      throw Error("INVALID_PRIVATE_FILE_MAP");
    for (const [key, name] of Object.entries(files)) {
      if (
        !privateSettings.has(key) ||
        typeof name !== "string" ||
        !/^[a-z][a-z0-9-]{1,95}$/.test(name)
      )
        throw Error("UNREVIEWED_PRIVATE_FILE_MAPPING");
      if (Object.hasOwn(env, key) && env[key] !== undefined)
        throw Error("AMBIGUOUS_RUNTIME_PRIVATE_SETTING");
      if (
        ["TRIXUS_JWT_PRIVATE_KEY", "TRIXUS_REFRESH_KEY_RING", "JWT_REFRESH_SECRET"].includes(key) &&
        manifest.descriptor?.tokenRole !== "issuer"
      )
        throw Error("PRIVATE_IDENTITY_KEY_IN_NON_ISSUER");
      if (
        key === "META_CREDENTIALS_ENCRYPTION_KEY" &&
        !["chat", "evolution-ingress", "chat-outbound"].includes(manifest.service)
      )
        throw Error("META_CREDENTIAL_IN_UNREVIEWED_SERVICE");
      if (key.startsWith("TRIXUS_CALLS_") && manifest.service !== "chat")
        throw Error("CALL_CREDENTIAL_IN_UNREVIEWED_SERVICE");
      const fd = openSync(resolve(secretRoot, name), constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        const stat = fstatSync(fd);
        if (!stat.isFile() || stat.size < 1 || stat.size > 65536)
          throw Error("INVALID_PRIVATE_FILE");
        const value = readFileSync(fd, "utf8").trim();
        if (!value || value.includes("\0")) throw Error("INVALID_PRIVATE_SETTING");
        env[key] = value;
      } finally {
        closeSync(fd);
      }
    }
  }
  delete env.TRIXUS_SECRET_FILES;
  return env;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const root = dirname(fileURLToPath(import.meta.url)),
      manifest = verifyRuntimeArtifact(root);
    if (process.env.TRIXUS_RUNTIME_VERIFY_ONLY === "true") {
      process.stdout.write(
        JSON.stringify({
          service: manifest.service,
          checksumsVerified: manifest.checksums.length,
          databaseConnected: false,
          activationApproved: false,
        }) + "\n",
      );
    } else {
      const env = runtimeEnvironment(manifest, process.env);
      if (typeof process.execve !== "function") throw Error("PINNED_POSIX_NODE_RUNTIME_REQUIRED");
      process.chdir(root);
      // Preserve PID 1 and native shutdown signals without a second Node process/pool.
      process.execve(process.execPath, [process.execPath, resolve(root, manifest.entry)], env);
    }
  } catch {
    process.stderr.write("Prepared runtime verification/configuration failed.\n");
    process.exitCode = 1;
  }
}
