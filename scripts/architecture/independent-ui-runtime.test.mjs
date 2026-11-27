import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { createIndependentUiRuntime, pinIndependentUiHtml } from "./independent-ui-runtime.mjs";

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const component = "ui_directory_contacts_ContatosPage";
function fixture({ hostBindings = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), "trixus-ui-native-"));
  const hostId = sha(randomUUID());
  const lock = sha("locked dependencies"),
    contract = sha("component contract");
  writeFileSync(
    join(root, ".trixus-ui-store.json"),
    JSON.stringify({ schemaVersion: 1, scope: "local-rehearsal", activationApproved: false }),
  );
  function artifact(kind, id, version, files, extra = {}) {
    const content = {
      schemaVersion: 1,
      kind,
      id,
      version,
      hostAbi: 1,
      activationApproved: false,
      lockSha256: lock,
      componentContractSha256: contract,
      entry: kind === "ui-module" ? "workspace.js" : "entry.js",
      imports: kind === "ui-module" ? {} : { react: "bridge.js" },
      sharedImports: kind === "ui-module" ? ["react"] : [],
      moduleImports: {},
      files: Object.entries(files).map(([path, text]) => ({
        path,
        sha256: sha(text),
        bytes: Buffer.byteLength(text),
      })),
      ...extra,
    };
    const manifest = { ...content, artifactId: sha(JSON.stringify(content)) };
    const folder =
      kind === "ui-module"
        ? join(root, "modules", id, manifest.artifactId)
        : join(root, kind === "ui-host" ? "host" : "server-host", hostId);
    mkdirSync(folder, { recursive: true });
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(folder, path, ".."), { recursive: true });
      writeFileSync(join(folder, path), text);
    }
    writeFileSync(join(folder, "ui-manifest.json"), JSON.stringify(manifest));
    return { manifest, folder };
  }
  const host = artifact(
    "ui-host",
    "shell",
    "1.0.0",
    {
      "entry.js": "export const host=true;",
      "bridge.js": "export * from 'react';",
      "assets/preloaded.js": "export const value=42;",
      "favicon-hom.ico": "icon bytes",
    },
    {
      bundleId: hostId,
      integration: "tanstack-start",
      ...(hostBindings
        ? {
            sharedExportsContract: 1,
            sharedExports: { react: ["createElement", "useState", "missingWidget"] },
          }
        : {}),
    },
  );
  const server = artifact(
    "ui-host-server",
    "shell",
    "1.0.0",
    { "entry.js": "export const server=true;", "bridge.js": "export * from 'react';" },
    {
      bundleId: hostId,
      ...(hostBindings
        ? {
            sharedExportsContract: 1,
            sharedExports: { react: ["createElement", "useState", "missingWidget"] },
          }
        : {}),
    },
  );
  function module(label, source) {
    return artifact(
      "ui-module",
      "directory",
      label === "A" ? "1.0.0" : "1.0.1",
      {
        "workspace.js":
          source ??
          `import {createElement,useState} from 'react';import {label} from './part.js';export const ${component}=()=>{const [value]=useState('shared-hooks');return createElement('p',null,label+' '+value);};export const reactIdentity=createElement;`,
        "part.js": `export const label=${JSON.stringify(label)};`,
        "workspace.css": ".fixture{color:blue}",
      },
      {
        componentExports: [component],
        stylesheets: ["workspace.css"],
        ...(hostBindings
          ? { requiredHostExportsContract: 1, requiredHostExports: { react: ["missingWidget"] } }
          : {}),
      },
    );
  }
  function select(module) {
    const content = {
      schemaVersion: 1,
      activationApproved: false,
      host: {
        bundleId: hostId,
        artifactId: host.manifest.artifactId,
        serverArtifactId: server.manifest.artifactId,
        imports: { react: `/host/${hostId}/bridge.js` },
        moduleImports: {},
      },
      modules: { directory: module.manifest.artifactId },
    };
    const selected = {
      ...content,
      snapshotId: sha(JSON.stringify(content)),
      selectionId: randomUUID(),
    };
    writeFileSync(join(root, "active.json"), JSON.stringify(selected));
  }
  const runtime = createIndependentUiRuntime({
    store: root,
    hostBundleId: hostId,
    hostNamespaces: Object.freeze({ react: React }),
  });
  return {
    root,
    runtime,
    module,
    select,
    dispose: () => rmSync(root, { recursive: true, force: true }),
  };
}

test("native SSR external modules use the actual host React dispatcher and immutable relative chunks", async () => {
  const f = fixture();
  try {
    f.select(f.module("A"));
    const snapshot = f.runtime.capture();
    await f.runtime.run(snapshot, async () => {
      const loaded = await f.runtime.load(snapshot.descriptor, "directory");
      assert.equal(loaded.reactIdentity, React.createElement);
      assert.equal(renderToString(React.createElement(loaded[component])), "<p>A shared-hooks</p>");
      assert.equal(f.runtime.current(), snapshot);
    });
    assert.throws(() => f.runtime.current(), /REQUEST_SNAPSHOT_REQUIRED/);
  } finally {
    f.dispose();
  }
});

test("a publication during an in-flight SSR request cannot change that request or its hydration descriptor", async () => {
  const f = fixture();
  try {
    f.select(f.module("A"));
    const first = f.runtime.capture();
    const next = f.module("B");
    await f.runtime.run(first, async () => {
      f.select(next);
      await Promise.resolve();
      assert.equal(f.runtime.current().descriptor.snapshotId, first.descriptor.snapshotId);
      const loaded = await f.runtime.load(first.descriptor, "directory");
      assert.equal(renderToString(React.createElement(loaded[component])), "<p>A shared-hooks</p>");
      const response = await pinIndependentUiHtml(
        new Response(
          '<html><head><script src="/assets/client.js"></script></head><body></body></html>',
          { headers: { "content-type": "text/html" } },
        ),
        first,
      );
      const html = await response.text();
      assert.ok(html.includes(first.descriptor.snapshotId));
      assert.ok(html.includes(first.descriptor.modules.directory.artifactId + "/workspace.css"));
      // Start's manifest and preload helper use this canonical content-hashed asset namespace.
      // Rewriting only HTML would evaluate the same host graph twice under different URLs.
      assert.ok(html.includes('<script src="/assets/client.js"></script>'));
      assert.equal(html.includes(`/host/${first.descriptor.hostBundleId}/assets/client.js`), false);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
    });
    const second = f.runtime.capture();
    assert.notEqual(second.descriptor.snapshotId, first.descriptor.snapshotId);
    const loaded = await f.runtime.load(second.descriptor, "directory");
    assert.equal(renderToString(React.createElement(loaded[component])), "<p>B shared-hooks</p>");
  } finally {
    f.dispose();
  }
});

test("tampered modules and assets fail closed while an already pinned older module remains usable", async () => {
  const f = fixture();
  try {
    const old = f.module("A");
    f.select(old);
    const pinned = f.runtime.capture();
    const safe = await f.runtime.load(pinned.descriptor, "directory");
    const corrupt = f.module("B");
    f.select(corrupt);
    const next = f.runtime.capture();
    const altered = readFileSync(join(corrupt.folder, "workspace.js"), "utf8").replace(
      "shared-hooks",
      "shared-nooks",
    );
    writeFileSync(join(corrupt.folder, "workspace.js"), altered);
    await assert.rejects(f.runtime.load(next.descriptor, "directory"), /CHECKSUM_MISMATCH/);
    assert.throws(
      () => f.runtime.asset(`/modules/directory/${corrupt.manifest.artifactId}/workspace.js`),
      /FILE_INVALID|CHECKSUM_MISMATCH/,
    );
    assert.equal(renderToString(React.createElement(safe[component])), "<p>A shared-hooks</p>");
    assert.throws(() =>
      f.runtime.asset(`/modules/directory/${old.manifest.artifactId}/../active.json`),
    );
  } finally {
    f.dispose();
  }
});

test("a browser module cannot import arbitrary Node capabilities in SSR", async () => {
  const f = fixture();
  try {
    f.select(
      f.module(
        "Unsafe",
        `import {readFileSync} from 'node:fs';export const ${component}=()=>readFileSync('/etc/passwd');`,
      ),
    );
    const snapshot = f.runtime.capture();
    await assert.rejects(
      f.runtime.load(snapshot.descriptor, "directory"),
      /UNREVIEWED_UI_SSR_IMPORT/,
    );
  } finally {
    f.dispose();
  }
});

test("real Start preload paths and historical public URLs resolve only listed host bytes", async () => {
  const f = fixture();
  try {
    const chunk = f.runtime.asset("/assets/preloaded.js");
    assert.equal(await chunk.text(), "export const value=42;");
    assert.equal(chunk.headers.get("content-type"), "text/javascript; charset=utf-8");
    const hostId = f.runtime.asset("/favicon-hom.ico");
    assert.equal(await hostId.text(), "icon bytes");
    assert.equal(f.runtime.asset("/assets/unknown.js"), undefined);
    assert.throws(() => f.runtime.asset("/assets/../entry.js"), /INVALID_UI_ASSET_PATH/);
  } finally {
    f.dispose();
  }
});

test("SSR checks actual host namespaces rather than accepting a claimed binding catalogue", () => {
  const f = fixture({ hostBindings: true });
  try {
    f.select(f.module("A"));
    assert.throws(
      () => f.runtime.capture(),
      /UI_SSR_HOST_EXPORT_MISSING:directory:react:missingWidget/,
    );
  } finally {
    f.dispose();
  }
});
