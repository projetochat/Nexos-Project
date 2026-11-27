import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { readFileSync, lstatSync, readdirSync } from "node:fs";
import * as nodeModule from "node:module";
import { resolve, dirname, sep, posix } from "node:path";
import { assertRequiredHostExports } from "./ui-shared-export-contract.mjs";

const hash = (value) => /^[a-f0-9]{64}$/.test(value ?? "");
const sha = (value) => createHash("sha256").update(value).digest("hex");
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
const key = Symbol.for("trixus.independent-ui.host-namespaces.v1");
const namespaces = (globalThis[key] ??= new Map());
const snapshots = new Map();
const requestSnapshot = new AsyncLocalStorage();
let hooks;

function noLinks(path) {
  for (let current = resolve(path); current !== dirname(current); current = dirname(current))
    if (lstatSync(current).isSymbolicLink()) throw Error("UI_RUNTIME_SYMLINK");
}
function readChecked(path, checksum, bytes) {
  noLinks(path);
  const stat = lstatSync(path);
  if (!stat.isFile() || (bytes !== undefined && stat.size !== bytes))
    throw Error("UI_RUNTIME_FILE_INVALID");
  const value = readFileSync(path);
  if (checksum && sha(value) !== checksum) throw Error("UI_RUNTIME_CHECKSUM_MISMATCH");
  return value;
}
function readManifest(folder, kind) {
  const value = JSON.parse(readChecked(resolve(folder, "ui-manifest.json")));
  const { artifactId, ...content } = value;
  if (
    !hash(artifactId) ||
    sha(JSON.stringify(content)) !== artifactId ||
    content.schemaVersion !== 1 ||
    content.kind !== kind ||
    content.hostAbi !== 1 ||
    content.activationApproved !== false ||
    !Array.isArray(content.files) ||
    !content.files.length
  )
    throw Error("INVALID_UI_RUNTIME_MANIFEST");
  const paths = new Set();
  for (const file of content.files) {
    if (
      !safeFile(file.path) ||
      paths.has(file.path) ||
      !hash(file.sha256) ||
      !Number.isSafeInteger(file.bytes) ||
      file.bytes < 0
    )
      throw Error("INVALID_UI_RUNTIME_ASSET");
    paths.add(file.path);
  }
  if (!paths.has(content.entry)) throw Error("UI_RUNTIME_ENTRY_NOT_LISTED");
  return value;
}
function readAsset(folder, manifest, path) {
  const file = manifest.files.find((file) => file.path === path);
  if (!file || !safeFile(path)) throw Error("UNLISTED_UI_RUNTIME_ASSET");
  return readChecked(resolve(folder, path), file.sha256, file.bytes);
}
function bridgeSource(hostId, specifier) {
  const namespace = namespaces.get(hostId)?.[specifier];
  if (!namespace) throw Error("UI_HOST_NAMESPACE_MISSING");
  const names = Object.getOwnPropertyNames(namespace).filter((name) => name !== "__esModule");
  const react = /^react(?:-dom)?(?:\/.*)?$/.test(specifier);
  if (react && !names.includes("default")) names.push("default");
  return (
    `const namespace=globalThis[Symbol.for(${JSON.stringify(Symbol.keyFor(key))})].get(${JSON.stringify(hostId)})[${JSON.stringify(specifier)}];\n` +
    names
      .map(
        (name, index) =>
          `const value${index}=${react && name === "default" ? "namespace.default??namespace" : `namespace[${JSON.stringify(name)}]`};export {value${index} as ${JSON.stringify(name)}};`,
      )
      .join("\n")
  );
}
function installHooks() {
  if (hooks) return;
  if (typeof nodeModule.registerHooks !== "function")
    throw Error("NODE_RUNTIME_WITH_SYNCHRONOUS_MODULE_HOOKS_REQUIRED");
  hooks = nodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.startsWith("trixus-ui-module:") || specifier.startsWith("trixus-ui-host:"))
        return { url: specifier, shortCircuit: true };
      if (!context.parentURL?.startsWith("trixus-ui-module:"))
        return nextResolve(specifier, context);
      const parent = new URL(context.parentURL);
      const snapshot = snapshots.get(parent.hostname);
      if (!snapshot) throw Error("UI_SSR_SNAPSHOT_NOT_REGISTERED");
      if (specifier.startsWith(".")) {
        const target = new URL(specifier, parent);
        if (
          target.hostname !== parent.hostname ||
          target.pathname.split("/")[1] !== parent.pathname.split("/")[1] ||
          target.search ||
          target.hash
        )
          throw Error("UI_MODULE_PATH_ESCAPE");
        return { url: target.href, shortCircuit: true };
      }
      const peer = snapshot.selection.host.moduleImports?.[specifier];
      if (peer) {
        const artifact = snapshot.modules[peer];
        if (!artifact) throw Error("UI_SSR_PEER_MISSING");
        return {
          url: `trixus-ui-module://${snapshot.descriptor.snapshotId}/${peer}/${artifact.manifest.entry}`,
          shortCircuit: true,
        };
      }
      if (!Object.hasOwn(snapshot.selection.host.imports, specifier))
        throw Error("UNREVIEWED_UI_SSR_IMPORT");
      return {
        url: `trixus-ui-host://${snapshot.descriptor.hostBundleId}/${Buffer.from(specifier).toString("base64url")}`,
        shortCircuit: true,
      };
    },
    load(url, context, nextLoad) {
      if (url.startsWith("trixus-ui-host:")) {
        const address = new URL(url);
        if (address.search || address.hash || !hash(address.hostname))
          throw Error("INVALID_UI_HOST_IMPORT");
        const specifier = Buffer.from(address.pathname.slice(1), "base64url").toString();
        return {
          format: "module",
          shortCircuit: true,
          source: bridgeSource(address.hostname, specifier),
        };
      }
      if (!url.startsWith("trixus-ui-module:")) return nextLoad(url, context);
      const address = new URL(url);
      const snapshot = snapshots.get(address.hostname);
      const [domain, ...parts] = address.pathname.slice(1).split("/");
      const artifact = snapshot?.modules[domain];
      const path = parts.join("/");
      if (!artifact || address.search || address.hash || !path.endsWith(".js") || !safeFile(path))
        throw Error("INVALID_UI_MODULE_IMPORT");
      return {
        format: "module",
        shortCircuit: true,
        source: readAsset(artifact.folder, artifact.manifest, path).toString(),
      };
    },
  });
}

/** Validates operator-published code, not tenant data. Reads the active selection exactly once per request. */
export function createIndependentUiRuntime({ store, hostBundleId, hostNamespaces }) {
  if (!hash(hostBundleId) || !hostNamespaces || typeof hostNamespaces !== "object")
    throw Error("EXPLICIT_UI_HOST_RUNTIME_REQUIRED");
  const root = resolve(store);
  noLinks(root);
  const marker = JSON.parse(readChecked(resolve(root, ".trixus-ui-store.json")));
  if (
    marker.schemaVersion !== 1 ||
    marker.scope !== "local-rehearsal" ||
    marker.activationApproved !== false
  )
    throw Error("OWNED_UI_RELEASE_STORE_REQUIRED");
  const previous = namespaces.get(hostBundleId);
  if (previous && previous !== hostNamespaces) throw Error("UI_HOST_SINGLETON_REINSTALL");
  namespaces.set(hostBundleId, hostNamespaces);
  // Validate retained, atomically published hosts before Nitro can serve its static tree.
  // Partial staging folders never have a hash-only directory name and cannot be selected.
  const canonicalAssets = new Map();
  for (const id of readdirSync(resolve(root, "host")).filter(hash)) {
    const folder = resolve(root, "host", id);
    const retained = readManifest(folder, "ui-host");
    if (retained.bundleId !== id) throw Error("UI_RETAINED_HOST_IDENTITY_MISMATCH");
    for (const file of retained.files) {
      readAsset(folder, retained, file.path);
      if (!file.path.startsWith("assets/")) continue;
      if (canonicalAssets.has(file.path) && canonicalAssets.get(file.path) !== file.sha256)
        throw Error("UI_CANONICAL_ASSET_COLLISION");
      canonicalAssets.set(file.path, file.sha256);
    }
  }
  installHooks();
  function capture() {
    const selected = JSON.parse(readChecked(resolve(root, "active.json")));
    const { snapshotId, selectionId, ...content } = selected;
    if (
      !hash(snapshotId) ||
      sha(JSON.stringify(content)) !== snapshotId ||
      !/^[a-f0-9-]{36}$/.test(selectionId ?? "") ||
      content.host?.bundleId !== hostBundleId
    )
      throw Error("UI_SNAPSHOT_HOST_MISMATCH");
    const hostFolder = resolve(root, "host", hostBundleId);
    const host = readManifest(hostFolder, "ui-host");
    const server = readManifest(resolve(root, "server-host", hostBundleId), "ui-host-server");
    if (
      host.artifactId !== content.host.artifactId ||
      server.artifactId !== content.host.serverArtifactId ||
      host.bundleId !== hostBundleId ||
      server.bundleId !== hostBundleId ||
      host.lockSha256 !== server.lockSha256 ||
      host.componentContractSha256 !== server.componentContractSha256 ||
      host.sharedExportsContract !== server.sharedExportsContract ||
      JSON.stringify(host.sharedExports ?? {}) !== JSON.stringify(server.sharedExports ?? {}) ||
      JSON.stringify(host.imports) !== JSON.stringify(server.imports)
    )
      throw Error("UI_RUNTIME_HOST_PAIR_MISMATCH");
    const expectedImports = Object.fromEntries(
      Object.entries(host.imports).map(([specifier, path]) => {
        if (
          !safeFile(path) ||
          !host.files.some((file) => file.path === path) ||
          !Object.hasOwn(hostNamespaces, specifier)
        )
          throw Error("UNLISTED_UI_HOST_BRIDGE");
        return [specifier, `/host/${hostBundleId}/${path}`];
      }),
    );
    if (
      JSON.stringify(content.host.imports) !== JSON.stringify(expectedImports) ||
      JSON.stringify(content.host.moduleImports ?? {}) !== JSON.stringify(host.moduleImports ?? {})
    )
      throw Error("UI_RUNTIME_HOST_IMPORTS_MISMATCH");
    const modules = {};
    const descriptor = { schemaVersion: 1, snapshotId, hostBundleId, modules: {} };
    const imports = { ...content.host.imports };
    for (const [domain, digest] of Object.entries(content.modules)) {
      if (!/^[a-z][a-z0-9-]*$/.test(domain) || !hash(digest))
        throw Error("INVALID_UI_RUNTIME_MODULE");
      const folder = resolve(root, "modules", domain, digest);
      const manifest = readManifest(folder, "ui-module");
      if (
        manifest.artifactId !== digest ||
        manifest.id !== domain ||
        manifest.lockSha256 !== host.lockSha256 ||
        manifest.componentContractSha256 !== host.componentContractSha256 ||
        !Array.isArray(manifest.componentExports) ||
        !Array.isArray(manifest.stylesheets)
      )
        throw Error("UI_RUNTIME_MODULE_INCOMPATIBLE");
      if (
        manifest.componentExports.some(
          (name) => typeof name !== "string" || !/^ui_[A-Za-z0-9_]+$/.test(name),
        ) ||
        manifest.stylesheets.some(
          (path) =>
            !safeFile(path) ||
            !path.endsWith(".css") ||
            !manifest.files.some((file) => file.path === path),
        )
      )
        throw Error("UI_RUNTIME_COMPONENT_ASSETS_INVALID");
      assertRequiredHostExports(manifest, host);
      for (const [specifier, names] of Object.entries(manifest.requiredHostExports ?? {}))
        for (const name of names)
          if (
            name !== "*" &&
            !Object.hasOwn(hostNamespaces[specifier] ?? {}, name) &&
            !(name === "default" && /^react(?:-dom)?(?:\/.*)?$/.test(specifier))
          )
            throw Error(`UI_SSR_HOST_EXPORT_MISSING:${domain}:${specifier}:${name}`);
      for (const specifier of manifest.sharedImports)
        if (
          !Object.hasOwn(hostNamespaces, specifier) ||
          !Object.hasOwn(content.host.imports, specifier)
        )
          throw Error("UI_RUNTIME_SINGLETON_NOT_EXPOSED");
      modules[domain] = { folder, manifest };
      descriptor.modules[domain] = {
        artifactId: digest,
        version: manifest.version,
        exports: [...manifest.componentExports],
        stylesheets: [...manifest.stylesheets],
      };
    }
    for (const [specifier, domain] of Object.entries(content.host.moduleImports ?? {})) {
      if (!modules[domain]) throw Error("UI_RUNTIME_PEER_NOT_SELECTED");
      imports[specifier] = `/modules/${domain}/${modules[domain].manifest.artifactId}/workspace.js`;
    }
    const snapshot = { selection: selected, descriptor, modules, imports, root, host, hostFolder };
    snapshots.set(snapshotId, snapshot);
    return snapshot;
  }
  return {
    capture,
    current() {
      const snapshot = requestSnapshot.getStore();
      if (!snapshot || snapshot.root !== root) throw Error("UI_REQUEST_SNAPSHOT_REQUIRED");
      return snapshot;
    },
    run(snapshot, work) {
      if (snapshot.root !== root) throw Error("FOREIGN_UI_REQUEST_SNAPSHOT");
      return requestSnapshot.run(snapshot, work);
    },
    async load(descriptor, domain) {
      const snapshot = snapshots.get(descriptor.snapshotId);
      const artifact = snapshot?.modules[domain];
      if (
        !artifact ||
        descriptor.hostBundleId !== hostBundleId ||
        descriptor.modules[domain]?.artifactId !== artifact.manifest.artifactId
      )
        throw Error("UI_REQUEST_MODULE_MISMATCH");
      return import(
        `trixus-ui-module://${descriptor.snapshotId}/${domain}/${artifact.manifest.entry}`
      );
    },
    asset(pathname) {
      // Vite's preload helper also requests content-hashed chunks through /assets.
      // Retained hosts may serve those bytes only when every matching manifest agrees.
      if (/^\/assets\//.test(pathname)) {
        const path = pathname.slice(1);
        if (!safeFile(path)) throw Error("INVALID_UI_ASSET_PATH");
        const matches = readdirSync(resolve(root, "host"))
          .filter(hash)
          .map((id) => ({ id, manifest: readManifest(resolve(root, "host", id), "ui-host") }))
          .map(({ id, manifest }) => ({
            id,
            file: manifest.files.find((file) => file.path === path),
          }))
          .filter(({ file }) => file);
        if (!matches.length) return undefined;
        if (new Set(matches.map(({ file }) => file.sha256)).size !== 1)
          throw Error("AMBIGUOUS_RETAINED_UI_ASSET");
        return this.asset(`/host/${matches[0].id}/${path}`);
      }
      if (/^\/(?:brands\/)?[a-z0-9-]+\.(?:png|svg|ico)$/.test(pathname))
        return this.asset(`/host/${hostBundleId}/${pathname.slice(1)}`);
      const module = pathname.match(/^\/modules\/([a-z][a-z0-9-]*)\/([a-f0-9]{64})\/(.+)$/);
      const host = pathname.match(/^\/host\/([a-f0-9]{64})\/(.+)$/);
      if (!module && !host) return undefined;
      const folder = module
        ? resolve(root, "modules", module[1], module[2])
        : resolve(root, "host", host[1]);
      const manifest = readManifest(folder, module ? "ui-module" : "ui-host");
      let path = module ? module[3] : host[2];
      // The library host historically stores public files under public/, while
      // Nitro publishes the same files at its public root. Keep the existing URL contract.
      if (!module && manifest.integration === "tanstack-start" && path.startsWith("public/"))
        path = path.slice(7);
      if (
        !safeFile(path) ||
        (!module && manifest.bundleId !== host[1]) ||
        (module && manifest.artifactId !== module[2])
      )
        throw Error("INVALID_UI_ASSET_RELEASE");
      const bytes = readAsset(folder, manifest, path);
      const extension = posix.extname(path);
      const mime =
        {
          ".js": "text/javascript; charset=utf-8",
          ".css": "text/css; charset=utf-8",
          ".json": "application/json; charset=utf-8",
          ".png": "image/png",
          ".svg": "image/svg+xml",
          ".ico": "image/x-icon",
          ".woff2": "font/woff2",
        }[extension] ?? "application/octet-stream";
      return new Response(bytes, {
        headers: {
          "content-type": mime,
          "cache-control": "public, max-age=31536000, immutable",
          "x-content-type-options": "nosniff",
        },
      });
    },
  };
}

export function pinIndependentUiHtml(response, snapshot) {
  if (!(response.headers.get("content-type") ?? "").includes("text/html"))
    return Promise.resolve(response);
  return response.text().then((html) => {
    if (!/<head(?:\s[^>]*)?>/i.test(html)) throw Error("UI_SNAPSHOT_HTML_HEAD_REQUIRED");
    const serialize = (value) =>
      JSON.stringify(value)
        .replaceAll("<", "\\u003c")
        .replaceAll("\u2028", "\\u2028")
        .replaceAll("\u2029", "\\u2029");
    const descriptor = snapshot.descriptor;
    const styles = Object.entries(descriptor.modules)
      .flatMap(([domain, module]) =>
        module.stylesheets.map(
          (path) =>
            `<link rel="stylesheet" href="/modules/${domain}/${module.artifactId}/${path}">`,
        ),
      )
      .join("");
    const prefix = `/host/${descriptor.hostBundleId}/`;
    html = html.replace(
      /\b(src|href)=(['"])(\/(?:host-runtime\.js|trixus-bridges\/)[^'"]+)\2/g,
      (_match, name, quote, path) => `${name}=${quote}${prefix}${path.slice(1)}${quote}`,
    );
    const pinned = html.replace(
      /<head(?:\s[^>]*)?>/i,
      (head) =>
        `${head}<script type="application/json" id="trixus-ui-snapshot">${serialize(descriptor)}</script><script type="importmap">${serialize({ imports: snapshot.imports })}</script>${styles}`,
    );
    const headers = new Headers(response.headers);
    headers.delete("content-length");
    headers.delete("etag");
    headers.set("cache-control", "private, no-store");
    headers.set("x-trixus-ui-snapshot", descriptor.snapshotId);
    return new Response(pinned, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  });
}
