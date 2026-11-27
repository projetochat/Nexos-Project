import { createHash, randomUUID } from "node:crypto";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import ts from "typescript";
import { uiPeerContracts } from "./ui-peer-contract.mjs";
import { assertRequiredHostExports } from "./ui-shared-export-contract.mjs";
import { dirname, resolve } from "node:path";
import { publicRuntimeKeys, validatePublicRuntime } from "./public-runtime-contract.mjs";

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const hash = (value) => /^[a-f0-9]{64}$/.test(value ?? "");
function noLinks(path) {
  for (let current = resolve(path); current !== dirname(current); current = dirname(current)) {
    try {
      if (lstatSync(current).isSymbolicLink()) throw Error("UI_STORE_SYMLINK");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
}
export const assertUiPathHasNoLinks = noLinks;
const safeFile = (path) =>
  typeof path === "string" &&
  path
    .split("/")
    .every(
      (part) =>
        /^[A-Za-z0-9_@.+[\]-]+$/.test(part) &&
        part !== "." &&
        part !== ".." &&
        !/^\.env/i.test(part),
    );
export function verifyUiArtifact(directory, expectedKind = "ui-module") {
  if (!["ui-module", "ui-host", "ui-host-server"].includes(expectedKind))
    throw Error("INVALID_UI_ARTIFACT_KIND");
  noLinks(directory);
  noLinks(resolve(directory, "ui-manifest.json"));
  const manifest = JSON.parse(readFileSync(resolve(directory, "ui-manifest.json"), "utf8"));
  const { artifactId, ...content } = manifest;
  if (
    content.schemaVersion !== 1 ||
    content.kind !== expectedKind ||
    content.hostAbi !== 1 ||
    content.activationApproved !== false ||
    !/^[a-z][a-z0-9-]*$/.test(content.id ?? "") ||
    !/^\d+\.\d+\.\d+$/.test(content.version ?? "") ||
    !hash(artifactId) ||
    sha(JSON.stringify(content)) !== artifactId ||
    !Array.isArray(content.routes) ||
    !content.routes.length ||
    !Array.isArray(content.files) ||
    !content.files.length ||
    !Array.isArray(content.sharedImports) ||
    !hash(content.lockSha256)
  )
    throw Error("INVALID_IMMUTABLE_UI_ARTIFACT");
  const expected = new Set(["ui-manifest.json"]);
  for (const file of content.files) {
    if (!safeFile(file.path) || expected.has(file.path) || !hash(file.sha256))
      throw Error("INVALID_UI_ASSET_PATH");
    expected.add(file.path);
    const path = resolve(directory, file.path);
    noLinks(path);
    if (
      !lstatSync(path).isFile() ||
      lstatSync(path).size !== file.bytes ||
      sha(readFileSync(path)) !== file.sha256
    )
      throw Error("UI_ASSET_CHECKSUM_MISMATCH");
  }
  const actual = new Set();
  const visit = (folder, prefix = "") => {
    for (const item of readdirSync(folder, { withFileTypes: true })) {
      const name = prefix + item.name;
      if (item.isSymbolicLink()) throw Error("UI_STORE_SYMLINK");
      if (item.isDirectory()) visit(resolve(folder, item.name), name + "/");
      else actual.add(name);
    }
  };
  visit(directory);
  if (
    expected.size !== actual.size ||
    [...expected].some((path) => !actual.has(path)) ||
    !content.files.some((file) => file.path === content.entry && file.path.endsWith(".js"))
  )
    throw Error("UI_ASSET_SET_MISMATCH");
  return manifest;
}
export function publishUiHost(store, source, { ssr = false } = {}) {
  assertStore(store);
  const kind = ssr ? "ui-host-server" : "ui-host";
  const folder = ssr ? "server-host" : "host";
  const manifest = verifyUiArtifact(source, kind);
  if (!hash(manifest.bundleId) || !manifest.imports || typeof manifest.imports !== "object")
    throw Error("INVALID_UI_HOST_MANIFEST");
  for (const path of Object.values(manifest.imports))
    if (!manifest.files.some((file) => file.path === path && file.path.endsWith(".js")))
      throw Error("UI_HOST_IMPORT_ASSET_MISSING");
  if (!ssr && existsSync(resolve(store, "host"))) {
    const canonical = new Map(
      manifest.files
        .filter((file) => file.path.startsWith("assets/"))
        .map((file) => [file.path, file.sha256]),
    );
    for (const id of readdirSync(resolve(store, "host")).filter(hash)) {
      const retained = verifyUiArtifact(resolve(store, "host", id), "ui-host");
      for (const file of retained.files)
        if (canonical.has(file.path) && canonical.get(file.path) !== file.sha256)
          throw Error("UI_CANONICAL_ASSET_COLLISION");
    }
  }
  const destination = resolve(store, folder, manifest.bundleId);
  noLinks(destination);
  if (existsSync(destination)) {
    if (verifyUiArtifact(destination, kind).artifactId !== manifest.artifactId)
      throw Error("UI_HOST_COLLISION");
  } else {
    mkdirSync(dirname(destination), { recursive: true });
    const staging = destination + ".building-" + randomUUID();
    try {
      cpSync(source, staging, { recursive: true, dereference: false, errorOnExist: true });
      if (verifyUiArtifact(staging, kind).artifactId !== manifest.artifactId)
        throw Error("UI_HOST_PUBLICATION_DRIFT");
      if (existsSync(destination)) throw Error("UI_HOST_PUBLICATION_CONFLICT");
      renameSync(staging, destination);
    } finally {
      if (existsSync(staging)) rmSync(staging, { recursive: true });
    }
  }
  return {
    hostAbi: manifest.hostAbi,
    bundleId: manifest.bundleId,
    artifactId: manifest.artifactId,
    lockSha256: manifest.lockSha256,
    moduleImports: manifest.moduleImports ?? {},
    imports: Object.fromEntries(
      Object.entries(manifest.imports).map(([specifier, path]) => [
        specifier,
        `/${folder}/${manifest.bundleId}/${path}`,
      ]),
    ),
  };
}
export function createUiStore(directory) {
  noLinks(directory);
  if (existsSync(directory)) throw Error("NEW_UI_STORE_DIRECTORY_REQUIRED");
  mkdirSync(directory, { recursive: true });
  writeFileSync(
    resolve(directory, ".trixus-ui-store.json"),
    JSON.stringify({ schemaVersion: 1, scope: "local-rehearsal", activationApproved: false }) +
      "\n",
    { flag: "wx" },
  );
}
function assertStore(directory) {
  noLinks(directory);
  noLinks(resolve(directory, ".trixus-ui-store.json"));
  const marker = JSON.parse(readFileSync(resolve(directory, ".trixus-ui-store.json"), "utf8"));
  if (
    marker.schemaVersion !== 1 ||
    marker.scope !== "local-rehearsal" ||
    marker.activationApproved !== false
  )
    throw Error("OWNED_UI_REHEARSAL_STORE_REQUIRED");
}
export function publishUiArtifact(store, source) {
  assertStore(store);
  const manifest = verifyUiArtifact(source);
  const destination = resolve(store, "modules", manifest.id, manifest.artifactId);
  noLinks(destination);
  if (existsSync(destination)) {
    if (verifyUiArtifact(destination).artifactId !== manifest.artifactId)
      throw Error("UI_STORE_COLLISION");
    return manifest;
  }
  mkdirSync(dirname(destination), { recursive: true });
  const staging = destination + ".building-" + randomUUID();
  try {
    cpSync(source, staging, { recursive: true, dereference: false, errorOnExist: true });
    if (verifyUiArtifact(staging).artifactId !== manifest.artifactId)
      throw Error("UI_PUBLICATION_DRIFT");
    if (existsSync(destination)) throw Error("UI_PUBLICATION_CONFLICT");
    renameSync(staging, destination);
  } finally {
    if (existsSync(staging)) rmSync(staging, { recursive: true });
  }
  return manifest;
}
/** Selects one domain locally. Old snapshots/assets are retained; no server or deployment is contacted. */
export function selectUiRelease(
  store,
  { expectedPrevious, domain, artifactId, host, publicConfig, seedModules },
) {
  assertStore(store);
  if (!/^[a-z][a-z0-9-]*$/.test(domain ?? "") || !hash(artifactId))
    throw Error("INVALID_UI_SELECTION");
  const lock = resolve(store, ".selection-lock");
  mkdirSync(lock); // Crash retains lock for explicit reconciliation, never automatic lease stealing.
  try {
    const activePath = resolve(store, "active.json");
    const previous = existsSync(activePath) ? JSON.parse(readFileSync(activePath, "utf8")) : null;
    if (previous) {
      const { snapshotId, selectionId, ...content } = previous;
      if (
        !hash(snapshotId) ||
        !/^[a-f0-9-]{36}$/.test(selectionId ?? "") ||
        sha(JSON.stringify(content)) !== snapshotId
      )
        throw Error("CORRUPTED_ACTIVE_UI_SNAPSHOT");
    }
    if ((previous?.selectionId ?? null) !== expectedPrevious)
      throw Error("UI_SELECTION_CAS_CONFLICT");
    if (previous && seedModules !== undefined) throw Error("INITIAL_UI_COHORT_ONLY");
    if (
      !host ||
      host.hostAbi !== 1 ||
      !hash(host.bundleId) ||
      !hash(host.lockSha256) ||
      !host.imports ||
      typeof host.imports !== "object"
    )
      throw Error("REVIEWED_UI_HOST_REQUIRED");
    const hostManifest = verifyUiArtifact(resolve(store, "host", host.bundleId), "ui-host");
    const serverHost = verifyUiArtifact(
      resolve(store, "server-host", host.bundleId),
      "ui-host-server",
    );
    if (
      !hash(host.serverArtifactId) ||
      serverHost.artifactId !== host.serverArtifactId ||
      serverHost.bundleId !== host.bundleId ||
      serverHost.lockSha256 !== host.lockSha256 ||
      serverHost.peerContractSha256 !== hostManifest.peerContractSha256 ||
      serverHost.componentContractSha256 !== hostManifest.componentContractSha256 ||
      serverHost.sharedExportsContract !== hostManifest.sharedExportsContract ||
      JSON.stringify(serverHost.sharedExports ?? {}) !==
        JSON.stringify(hostManifest.sharedExports ?? {}) ||
      JSON.stringify(serverHost.moduleImports ?? {}) !==
        JSON.stringify(hostManifest.moduleImports ?? {}) ||
      JSON.stringify(serverHost.imports) !== JSON.stringify(hostManifest.imports)
    )
      throw Error("SSR_CLIENT_HOST_PAIR_MISMATCH");
    const expectedImports = Object.fromEntries(
      Object.entries(hostManifest.imports ?? {}).map(([specifier, path]) => [
        specifier,
        `/host/${host.bundleId}/${path}`,
      ]),
    );
    if (
      hostManifest.bundleId !== host.bundleId ||
      hostManifest.artifactId !== host.artifactId ||
      hostManifest.lockSha256 !== host.lockSha256 ||
      JSON.stringify(expectedImports) !== JSON.stringify(host.imports)
    )
      throw Error("UI_HOST_MANIFEST_MISMATCH");
    const config = validatePublicRuntime(publicConfig);
    if (
      config.bundleId !== host.bundleId ||
      sha(
        JSON.stringify(
          Object.fromEntries(publicRuntimeKeys.map((key) => [key, config.values[key]])),
        ),
      ) !== config.configId
    )
      throw Error("UI_HOST_CONFIG_MISMATCH");
    const modules = { ...(previous?.modules ?? seedModules ?? {}), [domain]: artifactId };
    const requiredPeers = { ...(hostManifest.moduleImports ?? {}) };
    for (const [id, digest] of Object.entries(modules)) {
      if (!/^[a-z][a-z0-9-]*$/.test(id) || !hash(digest))
        throw Error("INVALID_RETAINED_UI_MODULE_REFERENCE");
      const manifest = verifyUiArtifact(resolve(store, "modules", id, digest));
      if (
        manifest.id !== id ||
        manifest.artifactId !== digest ||
        manifest.lockSha256 !== host.lockSha256 ||
        manifest.peerContractSha256 !== hostManifest.peerContractSha256
      )
        throw Error("INCOMPATIBLE_UI_HOST_DEPENDENCIES");
      if (
        hostManifest.integration === "tanstack-start" &&
        manifest.componentContractSha256 !== hostManifest.componentContractSha256
      )
        throw Error("INCOMPATIBLE_UI_COMPONENT_ABI");
      assertRequiredHostExports(manifest, hostManifest);
      for (const specifier of manifest.sharedImports) {
        const path = Object.hasOwn(host.imports, specifier) && host.imports[specifier];
        if (
          typeof path !== "string" ||
          !path.startsWith(`/host/${host.bundleId}/`) ||
          !safeFile(path.slice(`/host/${host.bundleId}/`.length))
        )
          throw Error("UNRESOLVED_PINNED_HOST_IMPORT");
      }
      for (const [specifier, peer] of Object.entries(manifest.moduleImports ?? {})) {
        if (Object.hasOwn(requiredPeers, specifier) && requiredPeers[specifier] !== peer)
          throw Error("CONFLICTING_UI_PEER_OWNER");
        requiredPeers[specifier] = peer;
      }
    }
    if (Object.keys(requiredPeers).length && !hash(hostManifest.peerContractSha256))
      throw Error("VERSIONED_UI_PEER_CONTRACT_REQUIRED");
    for (const [specifier, peer] of Object.entries(requiredPeers)) {
      if (!Object.hasOwn(modules, peer)) throw Error("PINNED_UI_PEER_MODULE_REQUIRED");
      const contract = uiPeerContracts.find(
        (item) => item.specifier === specifier && item.domain === peer,
      );
      if (!contract) throw Error("UNREVIEWED_UI_PEER_CONTRACT");
      const folder = resolve(store, "modules", peer, modules[peer]);
      const peerManifest = verifyUiArtifact(folder);
      const source = ts.createSourceFile(
        peerManifest.entry,
        readFileSync(resolve(folder, peerManifest.entry), "utf8"),
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.JS,
      );
      const names = new Set(
        source.statements
          .filter(ts.isExportDeclaration)
          .flatMap((statement) =>
            statement.exportClause && ts.isNamedExports(statement.exportClause)
              ? statement.exportClause.elements.map((element) => element.name.text)
              : [],
          ),
      );
      if (contract.exports.some((name) => !names.has(name)))
        throw Error("INCOMPATIBLE_UI_PEER_EXPORTS");
    }
    if (
      JSON.stringify(host.moduleImports ?? {}) !== JSON.stringify(hostManifest.moduleImports ?? {})
    )
      throw Error("UI_PEER_HOST_CONTRACT_MISMATCH");
    const snapshot = {
      schemaVersion: 1,
      activationApproved: false,
      host,
      publicConfig: config,
      modules,
    };
    const snapshotId = sha(JSON.stringify(snapshot));
    const result = { ...snapshot, snapshotId };
    const snapshots = resolve(store, "snapshots");
    mkdirSync(snapshots, { recursive: true });
    const immutablePath = resolve(snapshots, snapshotId + ".json");
    if (!existsSync(immutablePath))
      writeFileSync(immutablePath, JSON.stringify(result, null, 2) + "\n", { flag: "wx" });
    else if (readFileSync(immutablePath, "utf8") !== JSON.stringify(result, null, 2) + "\n")
      throw Error("IMMUTABLE_UI_SNAPSHOT_COLLISION");
    const selected = { ...result, selectionId: randomUUID() };
    const temporary = activePath + ".prepared-" + randomUUID();
    writeFileSync(temporary, JSON.stringify(selected, null, 2) + "\n", { flag: "wx" });
    renameSync(temporary, activePath);
    return selected;
  } finally {
    rmSync(lock, { recursive: true });
  }
}

/** One immutable snapshot determines every peer URL; there is no mutable latest lookup. */
export function uiImportMap(snapshot) {
  const imports = { ...snapshot.host.imports };
  for (const [specifier, domain] of Object.entries(snapshot.host.moduleImports ?? {})) {
    const digest = snapshot.modules[domain];
    if (!hash(digest) || !/^[a-z][a-z0-9-]*$/.test(domain) || Object.hasOwn(imports, specifier))
      throw Error("INVALID_PINNED_UI_PEER");
    imports[specifier] = `/modules/${domain}/${digest}/workspace.js`;
  }
  return { imports };
}
