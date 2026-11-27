import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { frontendTestInventory } from "./frontend-test-inventory.mjs";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const tests = frontendTestInventory(root);
if (!tests.vitest.length || !tests.node.length)
  throw new Error("Expected both declared test engines.");
process.stdout.write(
  JSON.stringify({
    testInventory: { vitest: tests.vitest.length, node: tests.node.length },
    omittedSuites: 0,
  }) + "\n",
);
let failed = false;
for (const args of [
  ["--test", ...tests.node],
  ["node_modules/vitest/vitest.mjs", "run", "--config", "vitest.frontend.config.ts"],
]) {
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    env: process.env,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) failed = true;
}
process.exitCode = failed ? 1 : 0;
