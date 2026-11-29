import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  runtimeEnvironment,
  verifyRuntimeArtifact,
} from "../../backend/scripts/service-runtime-launcher.mjs";
const sha = (value) => createHash("sha256").update(value).digest("hex");
function fixture(run) {
  const root = mkdtempSync(join(tmpdir(), "trixus-runtime-config-"));
  try {
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
test("requires complete executable checksums and rejects edited or linked files", () =>
  fixture((root) => {
    const code = "module.exports = true;",
      launcher = "// synthetic verification fixture";
    for (const [path, text] of [
      ["main.js", code],
      ["runtime-launcher.mjs", launcher],
    ])
      writeFileSync(join(root, path), text);
    writeFileSync(
      join(root, "artifact-manifest.json"),
      JSON.stringify({
        schemaVersion: 1,
        activationApproved: false,
        service: "fixture",
        entry: "main.js",
        checksums: [
          { path: "main.js", sha256: sha(code) },
          { path: "runtime-launcher.mjs", sha256: sha(launcher) },
        ],
      }),
    );
    assert.equal(verifyRuntimeArtifact(root).service, "fixture");
    writeFileSync(join(root, "unlisted.js"), "unexpected");
    assert.throws(() => verifyRuntimeArtifact(root), /FILE_SET/);
    rmSync(join(root, "unlisted.js"));
    writeFileSync(join(root, "main.js"), "changed");
    assert.throws(() => verifyRuntimeArtifact(root), /CHECKSUM/);
    rmSync(join(root, "main.js"));
    symlinkSync("runtime-launcher.mjs", join(root, "main.js"));
    assert.throws(() => verifyRuntimeArtifact(root));
  }));
test("loads only named private files without embedding values or passing the file map to the process", () =>
  fixture((root) => {
    const secrets = join(root, "private");
    mkdirSync(secrets);
    writeFileSync(join(secrets, "business-credential"), "synthetic-private-value\n");
    const env = runtimeEnvironment(
      { service: "chat", descriptor: { tokenRole: "verifier" } },
      { TRIXUS_SECRET_FILES: JSON.stringify({ DATABASE_URL: "business-credential" }) },
      secrets,
    );
    assert.equal(env.DATABASE_URL, "synthetic-private-value");
    assert.equal(env.TRIXUS_SERVICE_NAME, "chat");
    assert.equal(env.TRIXUS_SECRET_FILES, undefined);
    for (const key of [
      "AI_CREDENTIALS_ENCRYPTION_KEY",
      "TRIXUS_CALLS_TURN_SECRET",
      "TRIXUS_CALLS_SFU_KEY",
      "TRIXUS_CALLS_SFU_SECRET",
      "TRIXUS_CALLS_MEDIA_GATEWAY_SECRET",
      "META_CREDENTIALS_ENCRYPTION_KEY",
      "TRIXUS_LOGIN_METRICS_KEY",
      "TRIXUS_LOGIN_METRICS_PEERS_JSON",
    ]) {
      const configured = runtimeEnvironment(
        { service: "chat", descriptor: { tokenRole: "verifier" } },
        { TRIXUS_SECRET_FILES: JSON.stringify({ [key]: "business-credential" }) },
        secrets,
      );
      assert.equal(configured[key], "synthetic-private-value");
      assert.equal(configured.TRIXUS_SECRET_FILES, undefined);
    }
    assert.throws(
      () =>
        runtimeEnvironment(
          { service: "tasks", descriptor: { tokenRole: "verifier" } },
          {
            TRIXUS_SECRET_FILES: JSON.stringify({
              META_CREDENTIALS_ENCRYPTION_KEY: "business-credential",
            }),
          },
          secrets,
        ),
      /META_CREDENTIAL_IN_UNREVIEWED_SERVICE/,
    );
    for (const map of [
      { NODE_OPTIONS: "business-credential" },
      { DATABASE_URL: "../outside" },
      { TRIXUS_JWT_PRIVATE_KEY: "business-credential" },
    ])
      assert.throws(() =>
        runtimeEnvironment(
          { service: "chat", descriptor: { tokenRole: "verifier" } },
          { TRIXUS_SECRET_FILES: JSON.stringify(map) },
          secrets,
        ),
      );
    assert.throws(
      () =>
        runtimeEnvironment(
          { service: "chat" },
          {
            DATABASE_URL: "already-present",
            TRIXUS_SECRET_FILES: JSON.stringify({ DATABASE_URL: "business-credential" }),
          },
          secrets,
        ),
      /AMBIGUOUS/,
    );
    assert.throws(
      () => runtimeEnvironment({ service: "chat" }, { TRIXUS_SERVICE_NAME: "tickets" }, secrets),
      /IDENTITY/,
    );
  }));

test("native call private file credentials remain exclusive to Chat", () =>
  fixture((root) => {
    writeFileSync(join(root, "call-key"), "synthetic-call-private-value");
    for (const key of [
      "TRIXUS_CALLS_TURN_SECRET",
      "TRIXUS_CALLS_SFU_KEY",
      "TRIXUS_CALLS_SFU_SECRET",
      "TRIXUS_CALLS_MEDIA_GATEWAY_SECRET",
    ]) {
      for (const service of ["identity", "control", "tasks", "chat-inactivity"])
        assert.throws(
          () =>
            runtimeEnvironment(
              { service },
              { TRIXUS_SECRET_FILES: JSON.stringify({ [key]: "call-key" }) },
              root,
            ),
          /CALL_CREDENTIAL_IN_UNREVIEWED_SERVICE/,
        );
      assert.equal(
        runtimeEnvironment(
          { service: "chat" },
          { TRIXUS_SECRET_FILES: JSON.stringify({ [key]: "call-key" }) },
          root,
        )[key],
        "synthetic-call-private-value",
      );
    }
  }));
