import { uiComponentContract } from "./ui-component-contract.mjs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { registerHooks } from "node:module";
import {
  assertUiPathHasNoLinks,
  createUiStore,
  publishUiArtifact,
  publishUiHost,
  selectUiRelease,
} from "./ui-release-store.mjs";
import { publicRuntimeKeys, validatePublicRuntime } from "./public-runtime-contract.mjs";
import { packageAppUiHost } from "./package-app-ui-host.mjs";

// Builds a new review candidate. No database, migration, remote publication or active store is used.
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const [version, valuesFile, output, ...extra] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(version ?? "") || !valuesFile || !output || extra.length)
  throw Error("Usage: build-ui-candidate.mjs <version> <public-values.json> <new-local-output>");
if (typeof registerHooks !== "function") throw Error("NATIVE_UI_MODULE_HOOKS_REQUIRED");
const destination = resolve(output);
assertUiPathHasNoLinks(destination);
assertUiPathHasNoLinks(resolve(valuesFile));
if (
  ![".task-backups", ".release-artifacts"].some((folder) =>
    destination.startsWith(resolve(root, folder) + sep),
  ) ||
  existsSync(destination)
)
  throw Error("NEW_LOCAL_UI_CANDIDATE_DIRECTORY_REQUIRED");
for (const folder of [root, resolve(root, "backend")])
  if (readdirSync(folder).some((name) => /^\.env(?:\.|$)/.test(name) && name !== ".env.example"))
    throw Error("CLEAN_BUILD_WORKSPACE_WITHOUT_ENV_FILES_REQUIRED");
const sha = (value) => createHash("sha256").update(value).digest("hex");
const values = JSON.parse(readFileSync(resolve(valuesFile), "utf8"));
const orderedValues = Object.fromEntries(publicRuntimeKeys.map((key) => [key, values[key]]));
if (Object.keys(values).sort().join() !== [...publicRuntimeKeys].sort().join())
  throw Error("ONLY_EXPLICIT_PUBLIC_BUILD_VALUES_ALLOWED");
validatePublicRuntime({
  schemaVersion: 1,
  bundleId: "0".repeat(64),
  configId: sha(JSON.stringify(orderedValues)),
  values,
});
const sources = [];
function visit(folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) throw Error("UI_CANDIDATE_SOURCE_SYMLINK");
    const path = resolve(folder, entry.name);
    if (entry.isDirectory()) visit(path);
    else if (!/\.(?:test|spec)\./.test(entry.name))
      sources.push({
        path: relative(root, path).replaceAll("\\", "/"),
        sha256: sha(readFileSync(path)),
      });
  }
}
for (const folder of ["src", "public", "scripts/architecture"]) visit(resolve(root, folder));
for (const path of [
  "package.json",
  "bun.lock",
  "vite.config.ts",
  ...readdirSync(root).filter((name) => /^tsconfig(?:\.[A-Za-z0-9_-]+)*\.json$/.test(name)),
])
  sources.push({ path, sha256: sha(readFileSync(resolve(root, path))) });
sources.sort((a, b) => a.path.localeCompare(b.path));
const bundleId = sha(JSON.stringify(sources));
const env = Object.fromEntries(
  ["PATH", "HOME", "TMPDIR", "TEMP", "TMP", "SYSTEMROOT"]
    .filter((key) => process.env[key])
    .map((key) => [key, process.env[key]]),
);
Object.assign(env, orderedValues, { NODE_ENV: "production", NITRO_PRESET: "node-server" });
mkdirSync(destination, { recursive: true });
writeFileSync(
  resolve(destination, "source-input.json"),
  JSON.stringify({ bundleId, sources }, null, 2),
);
function run(args, additions = {}) {
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    env: { ...env, ...additions },
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error("UI_CANDIDATE_CHILD_FAILED:" + args[0]);
}
const domains = Object.keys(uiComponentContract);
const modules = domains.map((domain) => resolve(destination, "modules", domain));
for (let index = 0; index < domains.length; index++)
  run(["scripts/architecture/build-module-ui.mjs", domains[index], version, modules[index]]);
run(["scripts/architecture/build-independent-ui-app.mjs"], {
  TRIXUS_UI_RELEASE_ID: bundleId,
  TRIXUS_UI_MODULE_INPUTS: JSON.stringify(modules),
});
const packaged = packageAppUiHost({
  buildDirectory: resolve(root, ".output"),
  output: resolve(destination, "host-artifacts"),
});
if (packaged.bundleId !== bundleId) throw Error("UI_CANDIDATE_BUILD_IDENTITY_MISMATCH");
const store = resolve(destination, "store");
createUiStore(store);
const host = publishUiHost(store, packaged.manifests["ui-host"].directory);
const server = publishUiHost(store, packaged.manifests["ui-host-server"].directory, { ssr: true });
host.serverArtifactId = server.artifactId;
const seedModules = {};
for (const module of modules) {
  const manifest = publishUiArtifact(store, module);
  seedModules[manifest.id] = manifest.artifactId;
}
const publicConfig = validatePublicRuntime({
  schemaVersion: 1,
  bundleId,
  configId: sha(JSON.stringify(orderedValues)),
  values: orderedValues,
});
const snapshot = selectUiRelease(store, {
  expectedPrevious: null,
  domain: "chat",
  artifactId: seedModules.chat,
  host,
  publicConfig,
  seedModules,
});
writeFileSync(resolve(destination, "public-config.json"), JSON.stringify(publicConfig, null, 2));
const receipt = {
  schemaVersion: 1,
  bundleId,
  snapshotId: snapshot.snapshotId,
  modules: seedModules,
  hostArtifactId: host.artifactId,
  serverArtifactId: server.artifactId,
  activationApproved: false,
  deploymentExecuted: false,
  databaseConnected: false,
  scope: "New local review candidate; existing active store and running application unchanged",
};
writeFileSync(resolve(destination, "candidate.json"), JSON.stringify(receipt, null, 2) + "\n");
console.log(JSON.stringify(receipt));
