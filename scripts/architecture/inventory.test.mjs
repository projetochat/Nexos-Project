import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createInventory, localDependencyClosure } from "./inventory.mjs";

test("inventories inline controllers, aliases and array paths without evaluating product code", () => {
  const root = mkdtempSync(join(tmpdir(), "trixus-architecture-inventory-"));
  try {
    mkdirSync(join(root, "backend/src"), { recursive: true });
    writeFileSync(
      join(root, "backend/src/entry.module.ts"),
      `
      import { Controller as HttpController, Get, Module, UseGuards, RequirePermissions } from "@nestjs/common";
      import { LivenessModule } from "./liveness.module";
      throw new Error("This product code must never execute");
      const PREFIXES = ["one", "two"];
      @HttpController(PREFIXES) @UseGuards(Guard)
      export class InlineController {
        @Get(["", ":id"]) @RequirePermissions("contacts.read") list() { return prisma.contact.findMany(); }
        @Get(computed()) unresolved() {}
        onApplicationBootstrap() { return this.prisma.contact.update({}); }
        raw() { return this.prisma.$queryRaw\`SELECT count(*) FROM contacts\`; }
      }
      @Module({imports: [LivenessModule], controllers: [InlineController]}) export class EntryModule {}
    `,
    );
    writeFileSync(join(root, "backend/src/liveness.module.ts"), "export class LivenessModule {}");
    const first = createInventory(root);
    assert.equal(first.controllers.length, 1);
    assert.equal(first.endpoints.length, 2);
    assert.deepEqual(first.endpoints[0].candidatePaths, [
      "/api/one",
      "/api/one/:id",
      "/api/two",
      "/api/two/:id",
    ]);
    assert.equal(first.endpoints[1].unresolvedPath, true);
    assert.equal(first.lifecycleHooks.length, 1);
    assert.equal(first.writerCandidates.length, 2);
    assert.equal(first.writerCandidates[1].confidence, "raw-sql-candidate-requires-owner-review");
    assert.deepEqual(localDependencyClosure(first, "backend/src/entry.module.ts"), [
      "backend/src/entry.module.ts",
      "backend/src/liveness.module.ts",
    ]);
    assert.deepEqual(createInventory(root), first);
    assert.equal(existsSync(join(root, "runtime-side-effect")), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("standalone diagnostics cannot transitively import business or database modules", () => {
  const inventory = createInventory(process.cwd());
  const closure = localDependencyClosure(
    inventory,
    "backend/src/service-composition/diagnostics.application.ts",
  );
  assert.deepEqual(closure, [
    "backend/src/health/liveness.controller.ts",
    "backend/src/health/liveness.module.ts",
    "backend/src/health/liveness.ts",
    "backend/src/service-composition/diagnostics.application.ts",
  ]);
  assert.equal(
    inventory.unresolved.some((item) => closure.includes(item.file)),
    false,
  );
});

test("flags recovered syntax and dynamic module metadata instead of silently certifying them", () => {
  const root = mkdtempSync(join(tmpdir(), "trixus-architecture-incomplete-"));
  try {
    mkdirSync(join(root, "backend/src"), { recursive: true });
    writeFileSync(
      join(root, "backend/src/dynamic.ts"),
      `
      import {Module} from "@nestjs/common";
      @Module({...shared, imports, providers: buildProviders()}) class Dynamic {}
      const broken = ;
    `,
    );
    const result = createInventory(root);
    assert.equal(result.syntaxValid, false);
    for (const kind of ["parse-error", "dynamic-module-property", "dynamic-module-array"]) {
      assert.ok(result.unresolved.some((item) => item.kind === kind));
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
