import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateCatalog, parsePrisma, splitTop } from "./generate-table-dictionary.mjs";

test("schema parser preserves physical mappings, composite foreign keys and nested defaults", () => {
  const schema = `enum State {\n ACTIVE\n}\nmodel Parent {\n id String @id\n children Child[]\n @@map("parents")\n}\nmodel Child {\n id String @id @default(uuid())\n parentId String @map("parent_id")\n optional String?\n settings Json @default("{}")\n passwordHash String? @default("redacted-schema-literal")\n parent Parent @relation(fields: [parentId], references: [id], onDelete: Cascade)\n @@unique([parentId,id])\n @@map("children")\n}\n`;
  const tables = parsePrisma(schema),
    child = tables[1];
  assert.equal(child.name, "children");
  assert.equal(child.fields.find((f) => f.name === "parentId").column, "parent_id");
  assert.deepEqual(child.fields.find((f) => f.name === "parentId").foreignKeys, [
    { model: "Parent", field: "id", relation: "parent" },
  ]);
  assert.equal(child.fields.find((f) => f.name === "optional").required, false);
  assert.equal(child.fields.find((f) => f.name === "id").default, "uuid()");
  assert.equal(child.fields.find((f) => f.name === "parent").kind, "relation");
  assert.equal(child.fields.find((f) => f.name === "passwordHash").default, null);
  assert.equal(child.fields.find((f) => f.name === "passwordHash").sensitive, true);
  assert.throws(
    () => parsePrisma("model Broken {\n field UnknownType\n}"),
    /Unsupported Prisma type/,
  );
});
test("SQL splitting preserves JSON/check expressions without losing later columns", () => {
  assert.deepEqual(
    splitTop(
      "revision integer NOT NULL CHECK(revision>0),components jsonb,PRIMARY KEY(tenant_id,id)",
    ),
    [
      "revision integer NOT NULL CHECK(revision>0)",
      "components jsonb",
      "PRIMARY KEY(tenant_id,id)",
    ],
  );
});
test("catalog covers every declared model and current telemetry columns without connecting to a database", () => {
  const catalog = generateCatalog();
  const modelCount = [
    ...readFileSync("backend/prisma/schema.prisma", "utf8").matchAll(/^model\s+/gm),
  ].length;
  assert.equal(catalog.tables.length, modelCount + 8);
  assert.equal(catalog.scope, "ROOT_METADATA_ONLY");
  const vehicle = catalog.tables.find((t) => t.name === "vehicle_bindings");
  assert.equal(vehicle.fields.find((f) => f.name === "integration_id").required, false);
  assert.equal(vehicle.fields.find((f) => f.name === "external_id").required, false);
  assert.equal(vehicle.fields.find((f) => f.name === "id").required, true);
  assert.deepEqual(
    vehicle.fields.filter((f) => f.kind === "column" && f.id).map((f) => f.name),
    ["tenant_id", "id"],
  );
  assert(
    vehicle.fields.some(
      (f) => f.name === "data.driver" && f.kind === "json-property" && f.column === null,
    ),
  );
  assert(
    !vehicle.fields.some(
      (f) => f.kind === "column" && ["driver", "plate", "identification"].includes(f.name),
    ),
  );
  const dashboard = catalog.tables.find(
    (t) => t.schema === "trixus_telemetry" && t.name === "dashboard_configurations",
  );
  assert(dashboard.fields.some((f) => f.name === "components" && f.type === "jsonb"));
  const occurrence = catalog.tables.find(
    (t) => t.schema === "trixus_telemetry" && t.name === "occurrences",
  );
  assert(occurrence.fields.some((f) => f.name === "data" && f.kind === "column"));
  assert(occurrence.fields.find((f) => f.name === "event_key").foreignKeys.length);
  for (const table of catalog.tables)
    for (const screen of table.screens) {
      assert(screen.route.startsWith("/"));
      assert(!screen.route.includes("_/"));
      assert(readFileSync(screen.source, "utf8").includes("createFileRoute"));
    }
  const customer = catalog.tables.find((t) => t.model === "Customer");
  assert(customer.screens.some((s) => s.route === "/chamados/clientes"));
  const secret = catalog.tables.flatMap((t) => t.fields).filter((f) => f.sensitive);
  assert(secret.length);
  assert(secret.every((f) => f.default === null));
  assert(catalog.generatedFrom.every((s) => /^[a-f0-9]{64}$/.test(s.sha256)));
});
test("regeneration is deterministic and model metadata never includes runtime values", () => {
  assert.deepEqual(generateCatalog(), generateCatalog());
  const script = readFileSync("scripts/generate-table-dictionary.mjs", "utf8");
  assert(!script.includes("process.env"));
  assert(!script.includes("PrismaClient"));
  assert(!script.includes("$queryRaw"));
  const catalog = generateCatalog();
  assert(catalog.tables.every((t) => !("records" in t) && !("rows" in t)));
});
