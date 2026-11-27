import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { frontendTestInventory } from "./frontend-test-inventory.mjs";
function fixture(run) {
  const root = mkdtempSync(resolve(tmpdir(), "trixus-test-engines-"));
  for (const folder of ["src", "scripts"]) mkdirSync(resolve(root, folder));
  try {
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
test("discovers both engines without interpreting examples or comments as imports", () =>
  fixture((root) => {
    writeFileSync(
      resolve(root, "src/page.test.tsx"),
      'import { it } from "vitest"; const example = \'from "node:test"\';',
    );
    writeFileSync(
      resolve(root, "scripts/profile.test.mjs"),
      'import { test } from "node:test"; const example = \'from "vitest"\';',
    );
    writeFileSync(resolve(root, "src/page.tsx"), "export const page = 1;");
    assert.deepEqual(frontendTestInventory(root), {
      vitest: ["src/page.test.tsx"],
      node: ["scripts/profile.test.mjs"],
    });
  }));
test("new tests with ambiguous or missing engines fail instead of disappearing", () =>
  fixture((root) => {
    const file = resolve(root, "src/unknown.test.ts");
    for (const content of ["export const x=1;", 'import "vitest"; import "node:test";']) {
      writeFileSync(file, content);
      assert.throws(() => frontendTestInventory(root), /Ambiguous or unknown/);
    }
  }));
test("refuses links outside the intended source inventory", () =>
  fixture((root) => {
    symlinkSync(tmpdir(), resolve(root, "src/outside"), "dir");
    assert.throws(() => frontendTestInventory(root), /symbolic link/);
  }));
