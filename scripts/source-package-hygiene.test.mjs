import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
const checker = resolve("scripts/check-repository-hygiene.mjs");
function fixture(work) {
  const directory = mkdtempSync(join(tmpdir(), "trixus-package-hygiene-"));
  try {
    work(directory, (name, content) => {
      const file = join(directory, name);
      mkdirSync(resolve(file, ".."), { recursive: true });
      writeFileSync(file, content);
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
function check(directory) {
  return spawnSync(process.execPath, [checker, "--directory", directory], {
    encoding: "utf8",
    env: { ...process.env, PATH: "" },
  });
}
test("scans a clean source directory without requiring Git", () => {
  fixture((directory, write) => {
    write("src/example.ts", "export const value = 1;\n");
    write("backend/prisma/migrations/example/migration.sql", "SELECT 1;\n");
    const result = check(directory);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /2 arquivo\(s\) do pacote/);
  });
});
test("rejects private environments and non-migration SQL", () => {
  fixture((directory, write) => {
    write(".env", "");
    write("copy.sql", "SELECT 1;");
    const result = check(directory);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /arquivo de ambiente/);
    assert.match(result.stderr, /dump ou banco local/);
  });
});
test("retains credential rules and does not print the matched value", () => {
  fixture((directory, write) => {
    const sensitive = ["not", "a", "documented", "placeholder"].join("-");
    write("src/example.ts", "const admin" + 'Password = "' + sensitive + '";');
    const result = check(directory);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /credencial literal/);
    assert.ok(!result.stderr.includes(sensitive));
  });
});
test("a modified example cannot reuse a hash-based credential exception", () => {
  fixture((directory, write) => {
    write(
      ".env.example",
      "EXAMPLE_" + "PASSWORD=" + ["unexpected", "credential", "value"].join("-"),
    );
    assert.equal(check(directory).status, 1);
  });
});
test("rejects symlinks instead of reading outside the package", () => {
  fixture((directory, write) => {
    write("target.ts", "export {};");
    symlinkSync(join(directory, "target.ts"), join(directory, "linked.ts"));
    const result = check(directory);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /link or non-regular/);
  });
});
test("retains the existing maximum file size", () => {
  fixture((directory, write) => {
    write("large.bin", Buffer.alloc(5 * 1024 * 1024 + 1));
    const result = check(directory);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /arquivo maior/);
  });
});
