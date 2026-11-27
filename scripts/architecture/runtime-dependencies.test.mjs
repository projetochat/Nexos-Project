import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { selectRuntimeDependencies } from "../../backend/scripts/select-runtime-dependencies.mjs";

function fixture(run) {
  const root = mkdtempSync(join(tmpdir(), "trixus-dependency-proof-"));
  const a = join(root, "node_modules/.bun/a@1/node_modules/a"),
    b = join(root, "node_modules/.bun/b@2/node_modules/b");
  for (const p of [a, b, join(root, "backend/node_modules")]) mkdirSync(p, { recursive: true });
  writeFileSync(join(root, "package.json"), "{}");
  writeFileSync(
    join(root, "backend/package.json"),
    JSON.stringify({ dependencies: { a: "1.0.0" }, devDependencies: { unrelated: "1.0.0" } }),
  );
  writeFileSync(
    join(root, "bun.lock"),
    JSON.stringify({ lockfileVersion: 1, packages: { a: ["a@1.0.0"], b: ["b@2.0.0"] } }),
  );
  writeFileSync(join(a, "package.json"), '{"name":"a","version":"1.0.0","main":"index.js"}');
  writeFileSync(join(b, "package.json"), '{"name":"b","version":"2.0.0","main":"index.js"}');
  writeFileSync(join(a, "index.js"), 'module.exports=require("b")+1;');
  writeFileSync(join(b, "index.js"), "module.exports=41;");
  symlinkSync("../../node_modules/.bun/a@1/node_modules/a", join(root, "backend/node_modules/a"));
  symlinkSync("../../b@2/node_modules/b", join(root, "node_modules/.bun/a@1/node_modules/b"));
  try {
    run({ root, a, b, output: join(root, "output") });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
test("copies a runnable transitive graph without unrelated development dependencies", () =>
  fixture(({ root, output }) => {
    const result = selectRuntimeDependencies(root, output);
    assert.equal(result.installedPackages, 2);
    assert.equal(
      createRequire(join(output, "backend/probe.cjs"))(join(output, "backend/node_modules/a")),
      42,
    );
    const manifest = JSON.parse(readFileSync(join(output, "runtime-dependencies-manifest.json")));
    assert.deepEqual(manifest.directDependencies, ["a"]);
    assert.ok(manifest.files.every((f) => !f.path.includes("unrelated")));
    assert.throws(() => selectRuntimeDependencies(root, output), /NEW_RUNTIME/);
  }));
test("refuses version drift, environment files and dependency links outside the locked store", () => {
  for (const mutate of [
    ({ a }) => writeFileSync(join(a, "package.json"), '{"name":"a","version":"9.0.0"}'),
    ({ a }) => writeFileSync(join(a, ".env"), "synthetic sentinel"),
    ({ root, a }) => symlinkSync(join(root, "package.json"), join(a, "outside-link")),
  ])
    fixture((data) => {
      mutate(data);
      assert.throws(() => selectRuntimeDependencies(data.root, data.output));
    });
});
