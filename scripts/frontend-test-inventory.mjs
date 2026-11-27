import ts from "typescript";
import { readFileSync, readdirSync } from "node:fs";
import { resolve, relative } from "node:path";

/** Route every frontend/tooling test to its declared engine; unknown engines fail closed. */
export function frontendTestInventory(root) {
  const result = { vitest: [], node: [] };
  function visit(folder) {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) throw new Error("Unexpected symbolic link in test sources.");
      const path = resolve(folder, entry.name);
      if (entry.isDirectory()) {
        visit(path);
        continue;
      }
      if (!/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(entry.name)) continue;
      const content = readFileSync(path, "utf8"),
        file = relative(root, path).replaceAll("\\", "/");
      const imports = new Set();
      const ast = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, false);
      function scan(node) {
        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier))
          imports.add(node.moduleSpecifier.text);
        if (
          ts.isCallExpression(node) &&
          ts.isIdentifier(node.expression) &&
          node.expression.text === "require" &&
          node.arguments.length === 1 &&
          ts.isStringLiteral(node.arguments[0])
        )
          imports.add(node.arguments[0].text);
        ts.forEachChild(node, scan);
      }
      scan(ast);
      const node = imports.has("node:test"),
        vitest = imports.has("vitest");
      if (node === vitest) throw new Error("Ambiguous or unknown test engine: " + file);
      result[node ? "node" : "vitest"].push(file);
    }
  }
  for (const folder of ["src", "scripts"]) visit(resolve(root, folder));
  result.node.sort();
  result.vitest.sort();
  return result;
}
