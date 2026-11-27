import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync, lstatSync } from "node:fs";
import { resolve, relative } from "node:path";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const bundleId = process.env.TRIXUS_UI_RELEASE_ID;
if (!/^[a-f0-9]{64}$/.test(bundleId ?? "") || !process.env.TRIXUS_UI_MODULE_INPUTS)
  throw Error("EXPLICIT_INDEPENDENT_UI_BUILD_REQUIRED");
const result = spawnSync(
  process.execPath,
  ["--max-old-space-size=1536", "node_modules/vite/bin/vite.js", "build"],
  { stdio: "inherit" },
);
if (result.status !== 0) process.exit(result.status ?? 1);
const root = resolve(".output");
function list(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((item) => {
    const path = resolve(folder, item.name);
    if (lstatSync(path).isSymbolicLink()) throw Error("UI_BUILD_SYMLINK");
    return item.isDirectory()
      ? list(path)
      : [{ path: relative(root, path).replaceAll("\\", "/"), sha256: sha(readFileSync(path)) }];
  });
}
const graphs = Object.fromEntries(
  ["client", "ssr"].map((kind) => {
    const bytes = readFileSync(resolve(".task-backups/ui-build-graphs", bundleId, kind + ".json"));
    const graph = JSON.parse(bytes);
    if (
      graph.bundleId !== bundleId ||
      graph.environment !== kind ||
      graph.embeddedOwnerPages.length
    )
      throw Error("UI_COMPILED_GRAPH_IDENTITY_MISMATCH");
    return [kind, sha(bytes)];
  }),
);
writeFileSync(
  resolve(root, "ui-build-receipt.json"),
  JSON.stringify(
    {
      schemaVersion: 1,
      bundleId,
      graphs,
      files: [...list(resolve(root, "public")), ...list(resolve(root, "server"))].sort((a, b) =>
        a.path.localeCompare(b.path),
      ),
    },
    null,
    2,
  ),
);
