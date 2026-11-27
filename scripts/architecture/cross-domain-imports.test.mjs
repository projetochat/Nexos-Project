import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { collectCrossDomainImports, assertCrossDomainImports } from "./cross-domain-imports.mjs";
const base = "/virtual/backend/src";
const file = (text) =>
  ts.createSourceFile(base + "/conversations/example.ts", text, ts.ScriptTarget.Latest, true);
const empty = { schemaVersion: 1, edges: [], residualBusinessImportsRemain: true };

test("new transitive business imports cannot be introduced under an existing receipt", () => {
  const files = [file('import { CampaignsService } from "../campaigns/campaigns.service";')];
  assert.throws(
    () => assertCrossDomainImports(files, ts, empty, base),
    /CROSS_DOMAIN_IMPORT_REVIEW_REQUIRED/,
  );
});
test("type/value and imported operation changes require their own review", () => {
  const files = [file('import type { AuthenticatedUser } from "../auth/auth.types";')];
  const policy = { ...empty, edges: collectCrossDomainImports(files, ts, base) };
  assert.equal(assertCrossDomainImports(files, ts, policy, base).checked, 1);
  const changed = [file('import { AuthenticatedUser } from "../auth/auth.types";')];
  assert.throws(() => assertCrossDomainImports(changed, ts, policy, base), /REVIEW_REQUIRED/);
});
test("re-exports and dynamic imports cannot bypass dependency review", () => {
  for (const code of [
    'export { CampaignsService } from "../campaigns/campaigns.service";',
    'const p = import("../campaigns/campaigns.service");',
    'import Campaigns = require("../campaigns/campaigns.service");',
  ])
    assert.throws(() => assertCrossDomainImports([file(code)], ts, empty, base), /REVIEW_REQUIRED/);
  assert.throws(
    () => collectCrossDomainImports([file("const p = import(userSelectedModule);")], ts, base),
    /DYNAMIC_MODULE_DEPENDENCY_REVIEW_REQUIRED/,
  );
});
test("unknown source domains cannot silently become technical shared code", () => {
  const unknown = ts.createSourceFile(
    base + "/unreviewed/example.ts",
    'import { AuthenticatedUser } from "../auth/auth.types";',
    ts.ScriptTarget.Latest,
    true,
  );
  assert.throws(
    () => collectCrossDomainImports([unknown], ts, base),
    /SOURCE_DOMAIN_REVIEW_REQUIRED/,
  );
});

// Customer preview reuses the existing additional-field grant and projection;
// the reviewed receipt must not authorize arbitrary identity imports.
test("customer preview grants only the two reviewed additional-field access symbols", async () => {
  const { readFileSync } = await import("node:fs");
  const { resolve } = await import("node:path");
  const sourceRoot = resolve("backend/src");
  const name = resolve(sourceRoot, "conversations/conversations.controller.ts");
  const content = readFileSync(name, "utf8");
  const current = ts.createSourceFile(name, content, ts.ScriptTarget.Latest, true);
  assert.doesNotThrow(() => assertCrossDomainImports([current], ts, undefined, sourceRoot));
  const reviewedImport = current.statements.find(
    (statement) =>
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      statement.moduleSpecifier.text === "../auth/contact-additional-fields-access",
  );
  assert(reviewedImport && ts.isImportDeclaration(reviewedImport));
  const bindings = reviewedImport.importClause?.namedBindings;
  assert(bindings && ts.isNamedImports(bindings));
  assert.deepEqual(
    bindings.elements.map((element) => element.name.text),
    ["canReadContactAdditionalFields", "projectContactAdditionalFields"],
  );
  const expandedBindings = ts.factory.updateNamedImports(bindings, [
    ...bindings.elements,
    ts.factory.createImportSpecifier(
      false,
      undefined,
      ts.factory.createIdentifier("unreviewedGrant"),
    ),
  ]);
  const changedContent =
    content.slice(0, bindings.getStart(current)) +
    ts.createPrinter().printNode(ts.EmitHint.Unspecified, expandedBindings, current) +
    content.slice(bindings.end);
  assert.notEqual(changedContent, content, "the negative fixture must introduce a new import");
  const broader = ts.createSourceFile(name, changedContent, ts.ScriptTarget.Latest, true);
  assert.throws(
    () => assertCrossDomainImports([broader], ts, undefined, sourceRoot),
    /CROSS_DOMAIN_IMPORT_REVIEW_REQUIRED/,
  );
});
