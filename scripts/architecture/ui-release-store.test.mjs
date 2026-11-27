import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createUiStore,
  publishUiArtifact,
  publishUiHost,
  selectUiRelease,
  verifyUiArtifact,
} from "./ui-release-store.mjs";
import { publicRuntimeKeys } from "./public-runtime-contract.mjs";
const sha = (value) => createHash("sha256").update(value).digest("hex");
function fixture(run, { peers = false, hostBindings = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), "trixus-ui-store-test-"));
  const store = join(root, "store");
  createUiStore(store);
  const artifact = (id, version) => {
    const path = join(root, id + "-" + version);
    mkdirSync(path);
    const code = `export const version=${JSON.stringify(version)};${peers && id === "tickets" && version === "1.0.0" ? "export { version as TicketEditor };" : ""}`;
    writeFileSync(join(path, "workspace.js"), code);
    const data = {
      schemaVersion: 1,
      kind: "ui-module",
      id,
      version,
      hostAbi: 1,
      activationApproved: false,
      entry: "workspace.js",
      routes: ["/" + id],
      lockSha256: "a".repeat(64),
      sharedImports: ["react"],
      ...(hostBindings
        ? {
            requiredHostExportsContract: 1,
            requiredHostExports: { react: [version === "1.0.1" ? "missing" : "synthetic"] },
          }
        : {}),
      ...(peers ? { peerContractSha256: "c".repeat(64) } : {}),
      files: [{ path: "workspace.js", sha256: sha(code), bytes: Buffer.byteLength(code) }],
    };
    const manifest = { ...data, artifactId: sha(JSON.stringify(data)) };
    writeFileSync(join(path, "ui-manifest.json"), JSON.stringify(manifest));
    return { path, manifest };
  };
  const hostPath = join(root, "host-build");
  mkdirSync(hostPath);
  const hostCode = "export const synthetic = true;";
  writeFileSync(join(hostPath, "react.js"), hostCode);
  const hostContent = {
    schemaVersion: 1,
    kind: "ui-host",
    id: "shell",
    version: "1.0.0",
    hostAbi: 1,
    activationApproved: false,
    bundleId: "b".repeat(64),
    lockSha256: "a".repeat(64),
    entry: "react.js",
    routes: ["/"],
    sharedImports: [],
    imports: { react: "react.js" },
    ...(hostBindings ? { sharedExportsContract: 1, sharedExports: { react: ["synthetic"] } } : {}),
    ...(peers
      ? {
          peerContractSha256: "c".repeat(64),
          moduleImports: { "@/modules/tickets/page": "tickets" },
        }
      : {}),
    files: [{ path: "react.js", bytes: Buffer.byteLength(hostCode), sha256: sha(hostCode) }],
  };
  writeFileSync(
    join(hostPath, "ui-manifest.json"),
    JSON.stringify({ ...hostContent, artifactId: sha(JSON.stringify(hostContent)) }),
  );
  const host = publishUiHost(store, hostPath);
  const serverPath = join(root, "server-host-build");
  mkdirSync(serverPath);
  writeFileSync(join(serverPath, "react.js"), hostCode);
  const serverContent = { ...hostContent, kind: "ui-host-server" };
  writeFileSync(
    join(serverPath, "ui-manifest.json"),
    JSON.stringify({ ...serverContent, artifactId: sha(JSON.stringify(serverContent)) }),
  );
  host.serverArtifactId = publishUiHost(store, serverPath, { ssr: true }).artifactId;
  const values = Object.fromEntries(
    publicRuntimeKeys.map((key) => [key, key === "VITE_APP_MODE" ? "test" : ""]),
  );
  const publicConfig = {
    schemaVersion: 1,
    bundleId: host.bundleId,
    configId: sha(JSON.stringify(values)),
    values,
  };
  try {
    run({ root, store, artifact, host, publicConfig });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
test("publishes N/N+1, changes one module and returns without replacing another module or old assets", () =>
  fixture(({ store, artifact, host, publicConfig }) => {
    const a = artifact("tickets", "1.0.0"),
      b = artifact("chat", "1.0.0"),
      next = artifact("tickets", "1.0.1");
    for (const item of [a, b, next]) publishUiArtifact(store, item.path);
    const select = (previous, item) =>
      selectUiRelease(store, {
        expectedPrevious: previous?.selectionId ?? null,
        domain: item.manifest.id,
        artifactId: item.manifest.artifactId,
        host,
        publicConfig,
      });
    const n = select(select(null, a), b),
      plus = select(n, next),
      back = select(plus, a);
    assert.equal(n.modules.chat, plus.modules.chat);
    assert.equal(back.snapshotId, n.snapshotId);
    assert.equal(plus.modules.tickets, next.manifest.artifactId);
    assert.equal(
      JSON.parse(readFileSync(join(store, "snapshots", n.snapshotId + ".json"))).modules.tickets,
      a.manifest.artifactId,
    );
    for (const item of [a, b, next])
      assert.equal(
        verifyUiArtifact(join(store, "modules", item.manifest.id, item.manifest.artifactId))
          .artifactId,
        item.manifest.artifactId,
      );
    assert.throws(() => select(n, next), /CAS_CONFLICT/);
    assert.equal(JSON.parse(readFileSync(join(store, "active.json"))).snapshotId, back.snapshotId);
  }));
test("refuses tampered, linked, missing and extra assets before publication", () =>
  fixture(({ root, store, artifact }) => {
    const item = artifact("chat", "1.0.0");
    writeFileSync(join(item.path, "extra.js"), "unexpected");
    assert.throws(() => publishUiArtifact(store, item.path), /ASSET_SET/);
    rmSync(join(item.path, "extra.js"));
    writeFileSync(join(item.path, "workspace.js"), "tamper");
    assert.throws(() => publishUiArtifact(store, item.path), /CHECKSUM/);
    rmSync(join(item.path, "workspace.js"));
    symlinkSync(join(root, "elsewhere"), join(item.path, "workspace.js"));
    assert.throws(() => publishUiArtifact(store, item.path), /SYMLINK/);
  }));
test("rejects incompatible host imports, lock, public config and bundle before changing the active snapshot", () =>
  fixture(({ store, artifact, host, publicConfig }) => {
    const item = artifact("chat", "1.0.0");
    publishUiArtifact(store, item.path);
    const input = {
      expectedPrevious: null,
      domain: "chat",
      artifactId: item.manifest.artifactId,
      host,
      publicConfig,
    };
    for (const override of [
      { host: { ...host, imports: {} } },
      { host: { ...host, imports: { react: "https://untrusted.test/react.js" } } },
      { host: { ...host, lockSha256: "c".repeat(64) } },
      { publicConfig: { ...publicConfig, bundleId: "c".repeat(64) } },
      { publicConfig: { ...publicConfig, configId: "c".repeat(64) } },
    ])
      assert.throws(() => selectUiRelease(store, { ...input, ...override }));
    assert.equal(selectUiRelease(store, input).modules.chat, item.manifest.artifactId);
  }));

test("refuses a new real entry that removes an export required by an old consumer", () =>
  fixture(
    ({ store, artifact, host, publicConfig }) => {
      const original = artifact("tickets", "1.0.0"),
        next = artifact("tickets", "1.0.1");
      for (const item of [original, next]) publishUiArtifact(store, item.path);
      const current = selectUiRelease(store, {
        expectedPrevious: null,
        domain: "tickets",
        artifactId: original.manifest.artifactId,
        host,
        publicConfig,
      });
      assert.throws(
        () =>
          selectUiRelease(store, {
            expectedPrevious: current.selectionId,
            domain: "tickets",
            artifactId: next.manifest.artifactId,
            host,
            publicConfig,
          }),
        /INCOMPATIBLE_UI_PEER_EXPORTS/,
      );
      assert.equal(
        JSON.parse(readFileSync(join(store, "active.json"))).selectionId,
        current.selectionId,
      );
    },
    { peers: true },
  ));

test("rejects a canonical chunk collision before publishing a retained host", () =>
  fixture(({ root, store, host }) => {
    const original = JSON.parse(
      readFileSync(join(store, "host", host.bundleId, "ui-manifest.json")),
    );
    function candidate(id, code) {
      const folder = join(root, "candidate-" + id[0]);
      mkdirSync(join(folder, "assets"), { recursive: true });
      const bridge = readFileSync(join(store, "host", host.bundleId, "react.js"));
      writeFileSync(join(folder, "react.js"), bridge);
      writeFileSync(join(folder, "assets/shared-abcdef01.js"), code);
      const { artifactId: _previous, ...base } = original;
      const content = {
        ...base,
        bundleId: id,
        files: [
          { path: "react.js", bytes: bridge.length, sha256: sha(bridge) },
          { path: "assets/shared-abcdef01.js", bytes: Buffer.byteLength(code), sha256: sha(code) },
        ],
      };
      writeFileSync(
        join(folder, "ui-manifest.json"),
        JSON.stringify({ ...content, artifactId: sha(JSON.stringify(content)) }),
      );
      return folder;
    }
    publishUiHost(store, candidate("d".repeat(64), "export const value=1;"));
    assert.throws(
      () => publishUiHost(store, candidate("e".repeat(64), "export const value=2;")),
      /UI_CANONICAL_ASSET_COLLISION/,
    );
    assert.throws(
      () => readFileSync(join(store, "host", "e".repeat(64), "ui-manifest.json")),
      /ENOENT/,
    );
    publishUiHost(store, candidate("f".repeat(64), "export const value=1;"));
    assert.equal(
      verifyUiArtifact(join(store, "host", "f".repeat(64)), "ui-host").bundleId,
      "f".repeat(64),
    );
  }));

test("a module requiring a missing host binding cannot replace the active selection", () =>
  fixture(
    ({ store, artifact, host, publicConfig }) => {
      const original = artifact("chat", "1.0.0"),
        next = artifact("chat", "1.0.1");
      publishUiArtifact(store, original.path);
      publishUiArtifact(store, next.path);
      const current = selectUiRelease(store, {
        expectedPrevious: null,
        domain: "chat",
        artifactId: original.manifest.artifactId,
        host,
        publicConfig,
      });
      assert.throws(
        () =>
          selectUiRelease(store, {
            expectedPrevious: current.selectionId,
            domain: "chat",
            artifactId: next.manifest.artifactId,
            host,
            publicConfig,
          }),
        /UI_HOST_EXPORT_MISSING:chat:react:missing/,
      );
      assert.equal(
        JSON.parse(readFileSync(join(store, "active.json"))).selectionId,
        current.selectionId,
      );
    },
    { hostBindings: true },
  ));
