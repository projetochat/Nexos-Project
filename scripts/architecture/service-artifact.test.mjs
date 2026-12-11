import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  cpSync,
  writeFileSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash, randomUUID } from "node:crypto";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
async function fixture(run) {
  const folder = mkdtempSync(resolve(tmpdir(), "trixus-artifact-test-"));
  const backend = resolve(folder, "backend");
  for (const dir of ["scripts", "src/generated/prisma", "src/processing", "prisma/migrations"])
    mkdirSync(resolve(backend, dir), { recursive: true });
  for (const name of ["build-service.mjs", "service-schema.mjs", "service-runtime-launcher.mjs"])
    cpSync(resolve(root, "backend/scripts", name), resolve(backend, "scripts", name));
  cpSync(
    resolve(root, "backend/src/processing/bullmq-script.d.ts"),
    resolve(backend, "src/processing/bullmq-script.d.ts"),
  );
  symlinkSync(resolve(root, "backend/node_modules"), resolve(backend, "node_modules"), "dir");
  const write = (path, value) => writeFileSync(resolve(folder, path), value);
  write("package.json", '{"private":true}');
  write("bun.lock", "synthetic fixture lock; no install or network access");
  write("backend/package.json", '{"private":true,"dependencies":{}}');
  write(
    "backend/services.manifest.json",
    JSON.stringify({ schemaVersion: 1, services: { fixture: { entry: "src/fixture.main.ts" } } }),
  );
  write(
    "backend/tsconfig.build.json",
    JSON.stringify({
      compilerOptions: {
        target: "ES2022",
        module: "CommonJS",
        strict: true,
        skipLibCheck: true,
        types: [],
        declaration: true,
      },
    }),
  );
  write("backend/src/fixture.main.ts", 'export const value: string = "synthetic";');
  const schema = "model Fixture { id String @id }";
  write("backend/prisma/schema.prisma", schema);
  write("backend/src/generated/prisma/schema.prisma", schema);
  write("backend/prisma/migrations/migration_lock.toml", 'provider = "postgresql"');
  mkdirSync(resolve(folder, "scripts/architecture"), { recursive: true });
  for (const name of [
    "service-boundaries.mjs",
    "service-data-boundary.mjs",
    "service-write-boundaries.mjs",
    "cross-domain-imports.mjs",
    "cross-domain-imports.json",
  ])
    cpSync(
      resolve(root, "scripts/architecture", name),
      resolve(folder, "scripts/architecture", name),
    );
  const profile = { tables: [] };
  write("scripts/architecture/fixture-db-profile.json", JSON.stringify(profile));
  write(
    "scripts/architecture/service-data-ownership.json",
    JSON.stringify({
      schemaVersion: 1,
      schemaSha256: createHash("sha256").update(schema).digest("hex"),
      closureEligible: false,
      tables: [{ model: "Fixture", table: "Fixture", logicalOwner: "fixture" }],
      residualCrossDomainFlowGroups: 1,
      profiles: {
        fixture: {
          profile: "fixture-only",
          file: "scripts/architecture/fixture-db-profile.json",
          pointer: "",
          sha256: createHash("sha256").update(JSON.stringify(profile)).digest("hex"),
        },
      },
    }),
  );
  const builder = await import(
    pathToFileURL(resolve(backend, "scripts/build-service.mjs")).href + "?" + randomUUID()
  );
  try {
    await run({ folder, backend, write, build: builder.buildService });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

test("creates an independent artifact with matching provenance and file checksums", async () =>
  fixture(({ backend, build }) => {
    const result = build("fixture");
    assert.equal(result.databaseConnection, false);
    const output = resolve(backend, "dist-services/fixture");
    const manifest = JSON.parse(readFileSync(resolve(output, "artifact-manifest.json"), "utf8"));
    assert.equal(manifest.activationApproved, false);
    assert.equal(manifest.entry, "fixture.main.js");
    assert.deepEqual(manifest.compilerSupport, [
      {
        path: "backend/src/processing/bullmq-script.d.ts",
        sha256: createHash("sha256")
          .update(readFileSync(resolve(backend, "src/processing/bullmq-script.d.ts")))
          .digest("hex"),
      },
    ]);
    assert.deepEqual(
      manifest.source.map((item) => item.path),
      ["backend/src/fixture.main.ts"],
    );
    for (const item of manifest.checksums)
      assert.equal(
        createHash("sha256")
          .update(readFileSync(resolve(output, item.path)))
          .digest("hex"),
        item.sha256,
      );
  }));

test("rejects unknown names and refuses to replace an unrelated or linked output", async () =>
  fixture(({ folder, backend, build }) => {
    assert.throws(() => build("../other"), /Unknown/);
    const output = resolve(backend, "dist-services/fixture");
    mkdirSync(output, { recursive: true });
    writeFileSync(resolve(output, "keep.txt"), "untouched");
    assert.throws(() => build("fixture"), /unrelated/);
    assert.equal(readFileSync(resolve(output, "keep.txt"), "utf8"), "untouched");
    rmSync(output, { recursive: true });
    symlinkSync(folder, output, "dir");
    assert.throws(() => build("fixture"), /unrelated/);
  }));

test("schema or TypeScript drift cannot replace a previously prepared artifact", async () =>
  fixture(({ backend, write, build }) => {
    build("fixture");
    const manifestPath = resolve(backend, "dist-services/fixture/artifact-manifest.json");
    const previous = readFileSync(manifestPath, "utf8");
    write("backend/prisma/schema.prisma", "model Fixture { id Int @id }");
    assert.throws(() => build("fixture"));
    assert.equal(readFileSync(manifestPath, "utf8"), previous);
    write("backend/prisma/schema.prisma", "model Fixture { id String @id }");
    write("backend/src/fixture.main.ts", "export const value: string = 42;");
    assert.throws(() => build("fixture"), /not assignable/);
    assert.equal(readFileSync(manifestPath, "utf8"), previous);
    write("backend/src/app.module.ts", "export const app = 1;");
    write("backend/src/fixture.main.ts", 'export { app } from "./app.module";');
    assert.throws(() => build("fixture"), /main application composition/);
    assert.equal(readFileSync(manifestPath, "utf8"), previous);
  }));

test("an unreviewed compiler declaration cannot replace a prepared artifact", async () =>
  fixture(({ backend, write, build }) => {
    build("fixture");
    const manifestPath = resolve(backend, "dist-services/fixture/artifact-manifest.json");
    const previous = readFileSync(manifestPath, "utf8");
    write("backend/src/processing/bullmq-script.d.ts", 'declare module "*";');
    assert.throws(() => build("fixture"), /UNREVIEWED_BULL_SCRIPT_DECLARATION/);
    assert.equal(readFileSync(manifestPath, "utf8"), previous);
  }));
