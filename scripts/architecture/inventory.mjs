import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const HTTP = new Set(["Get", "Post", "Put", "Patch", "Delete", "Options", "Head", "All"]);
const WRITES = new Set([
  "create",
  "createMany",
  "createManyAndReturn",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "upsert",
  "delete",
  "deleteMany",
  "$executeRaw",
  "$executeRawUnsafe",
  "$queryRaw",
  "$queryRawUnsafe",
]);
const HOOKS = new Set([
  "onModuleInit",
  "onApplicationBootstrap",
  "onModuleDestroy",
  "onApplicationShutdown",
]);
const hash = (text) => createHash("sha256").update(text).digest("hex");

function filesUnder(folder) {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { withFileTypes: true })
    .flatMap((entry) => {
      if (entry.isSymbolicLink() || ["generated", "node_modules", "dist"].includes(entry.name))
        return [];
      const path = resolve(folder, entry.name);
      if (entry.isDirectory()) return filesUnder(path);
      return entry.name.endsWith(".ts") &&
        !entry.name.endsWith(".spec.ts") &&
        !entry.name.endsWith(".d.ts")
        ? [path]
        : [];
    })
    .sort();
}

/** Reads syntax only. Never imports, evaluates or instantiates application code. */
export function createInventory(root) {
  root = resolve(root);
  const report = {
    schemaVersion: 1,
    scope: "static-declarations-not-runtime-registration",
    files: [],
    imports: [],
    modules: [],
    controllers: [],
    endpoints: [],
    lifecycleHooks: [],
    writerCandidates: [],
    unresolved: [],
  };
  const sources = filesUnder(resolve(root, "backend/src"));
  for (const path of sources) {
    const content = readFileSync(path, "utf8");
    const file = relative(root, path).replaceAll("\\", "/");
    const ast = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true);
    const aliases = new Map();
    const constants = new Map();
    const location = (node) => ({
      file,
      line: ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1,
    });
    for (const diagnostic of ast.parseDiagnostics) {
      report.unresolved.push({
        file,
        line: ast.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line + 1,
        kind: "parse-error",
        code: diagnostic.code,
      });
    }
    report.files.push({ file, sha256: hash(content) });
    for (const statement of ast.statements) {
      if (ts.isVariableStatement(statement)) {
        for (const item of statement.declarationList.declarations) {
          if (ts.isIdentifier(item.name) && item.initializer)
            constants.set(item.name.text, item.initializer);
        }
      }
      if (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) {
        if (!statement.moduleSpecifier || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
        const specifier = statement.moduleSpecifier.text;
        const imported = ts.isImportDeclaration(statement) ? statement.importClause : undefined;
        if (imported?.namedBindings && ts.isNamedImports(imported.namedBindings)) {
          for (const item of imported.namedBindings.elements)
            aliases.set(item.name.text, item.propertyName?.text ?? item.name.text);
        }
        let target = null;
        if (specifier.startsWith(".")) {
          for (const candidate of [
            resolve(dirname(path), specifier + ".ts"),
            resolve(dirname(path), specifier, "index.ts"),
          ]) {
            if (existsSync(candidate)) {
              target = relative(root, candidate).replaceAll("\\", "/");
              break;
            }
          }
        }
        report.imports.push({
          ...location(statement),
          specifier,
          target,
          typeOnly: Boolean(imported?.isTypeOnly),
        });
      }
    }
    function literal(node, seen = new Set()) {
      if (!node) return { known: true, value: "" };
      if (ts.isStringLiteralLike(node)) return { known: true, value: node.text };
      if (ts.isArrayLiteralExpression(node)) {
        const values = node.elements.map((item) => literal(item, seen));
        return values.every((item) => item.known)
          ? { known: true, value: values.map((item) => item.value) }
          : { known: false };
      }
      if (ts.isIdentifier(node) && constants.has(node.text) && !seen.has(node.text)) {
        return literal(constants.get(node.text), new Set([...seen, node.text]));
      }
      return { known: false };
    }
    function decorators(node) {
      return (ts.canHaveDecorators(node) ? (ts.getDecorators(node) ?? []) : []).map((item) => {
        const call = item.expression;
        const expr = ts.isCallExpression(call) ? call.expression : call;
        const name = aliases.get(expr.getText(ast)) ?? expr.getText(ast);
        return { name, args: ts.isCallExpression(call) ? [...call.arguments] : [], node: item };
      });
    }
    function metadata(items) {
      return items
        .filter((item) =>
          [
            "UseGuards",
            "RequirePermissions",
            "RequirePlatformPermissions",
            "RequireTenantFeature",
          ].includes(item.name),
        )
        .map((item) => {
          const arguments_ = item.args.map((argument) => {
            const result = literal(argument);
            return result.known
              ? result.value
              : { unresolved: true, syntaxKind: ts.SyntaxKind[argument.kind] };
          });
          return { decorator: item.name, arguments: arguments_ };
        });
    }
    function visit(node, owner = null) {
      if (ts.isClassDeclaration(node)) {
        owner = node.name?.text ?? "<anonymous>";
        const all = decorators(node);
        const module = all.find((item) => item.name === "Module");
        if (module) {
          const item = {
            ...location(node),
            name: owner,
            global: all.some((item) => item.name === "Global"),
            metadata: {},
          };
          const object = module.args[0];
          if (object && ts.isObjectLiteralExpression(object)) {
            for (const property of object.properties) {
              if (ts.isSpreadAssignment(property) || ts.isShorthandPropertyAssignment(property)) {
                report.unresolved.push({
                  ...location(property),
                  kind: "dynamic-module-property",
                  symbol: owner,
                });
              }
              if (
                ts.isPropertyAssignment(property) &&
                ["imports", "controllers", "providers", "exports"].includes(
                  property.name.getText(ast),
                )
              ) {
                const value = property.initializer;
                item.metadata[property.name.getText(ast)] = ts.isArrayLiteralExpression(value)
                  ? value.elements.map((element) => {
                      if (!ts.isIdentifier(element))
                        report.unresolved.push({
                          ...location(element),
                          kind: "module-element-needs-review",
                          symbol: owner,
                        });
                      return {
                        expression: element.getText(ast),
                        resolvedSymbol: ts.isIdentifier(element),
                      };
                    })
                  : [{ unresolved: true, ...location(value) }];
                if (!ts.isArrayLiteralExpression(value))
                  report.unresolved.push({
                    ...location(value),
                    kind: "dynamic-module-array",
                    symbol: owner,
                  });
              }
            }
          } else
            report.unresolved.push({
              ...location(node),
              kind: "dynamic-module-metadata",
              symbol: owner,
            });
          report.modules.push(item);
        }
        const controller = all.find((item) => item.name === "Controller");
        if (controller) {
          const prefix = literal(controller.args[0]);
          const prefixes = prefix.known ? [prefix.value].flat() : [];
          const entry = { ...location(node), name: owner, prefixes, classMetadata: metadata(all) };
          report.controllers.push(entry);
          if (!prefix.known)
            report.unresolved.push({ ...location(node), kind: "controller-path", symbol: owner });
          for (const member of node.members) {
            if (!ts.isMethodDeclaration(member)) continue;
            const methodDecorators = decorators(member);
            for (const endpoint of methodDecorators.filter((item) => HTTP.has(item.name))) {
              const path = literal(endpoint.args[0]);
              const paths = path.known ? [path.value].flat() : [];
              report.endpoints.push({
                ...location(member),
                controller: owner,
                handler: member.name.getText(ast),
                method: endpoint.name.toUpperCase(),
                controllerPaths: prefixes,
                methodPaths: paths,
                candidatePaths: prefixes.flatMap((prefix) =>
                  paths.map(
                    (path) =>
                      "/" +
                      ["api", prefix, path]
                        .filter(Boolean)
                        .join("/")
                        .replace(/\/{2,}/g, "/"),
                  ),
                ),
                classMetadata: metadata(all),
                methodMetadata: metadata(methodDecorators),
                unresolvedPath: !prefix.known || !path.known,
              });
              if (!path.known)
                report.unresolved.push({ ...location(member), kind: "method-path", symbol: owner });
            }
          }
        }
      }
      if (ts.isMethodDeclaration(node) && HOOKS.has(node.name.getText(ast)))
        report.lifecycleHooks.push({ ...location(node), owner, hook: node.name.getText(ast) });
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        WRITES.has(node.expression.name.text)
      ) {
        report.writerCandidates.push({
          ...location(node),
          owner,
          operation: node.expression.name.text,
          receiver: node.expression.expression.getText(ast),
          confidence: "syntax-candidate-requires-owner-review",
        });
      }
      if (
        ts.isTaggedTemplateExpression(node) &&
        ts.isPropertyAccessExpression(node.tag) &&
        WRITES.has(node.tag.name.text)
      ) {
        report.writerCandidates.push({
          ...location(node),
          owner,
          operation: node.tag.name.text,
          receiver: node.tag.expression.getText(ast),
          confidence: "raw-sql-candidate-requires-owner-review",
        });
      }
      if (
        ts.isCallExpression(node) &&
        ["require", "import"].includes(node.expression.getText(ast))
      ) {
        report.unresolved.push({ ...location(node), kind: "runtime-import-call", symbol: owner });
      }
      ts.forEachChild(node, (child) => visit(child, owner));
    }
    visit(ast);
  }
  report.sourceFingerprint = hash(JSON.stringify(report.files));
  report.syntaxValid = !report.unresolved.some((item) => item.kind === "parse-error");
  report.limitations = [
    "Candidate paths assume the current global /api prefix; runtime versioning, inheritance and dynamic registration need review.",
    "Decorators are declared metadata, not proof of effective authorization or registered endpoints.",
    "Writer candidates are syntactic: calls may be non-database operations; aliases, helpers, SQL contents and dynamic calls require review.",
    "Imports graph covers static relative .ts/index.ts declarations; dynamic calls are flagged, not executed.",
  ];
  return report;
}

export function localDependencyClosure(inventory, entry) {
  const visited = new Set();
  const pending = [entry];
  while (pending.length) {
    const file = pending.pop();
    if (visited.has(file)) continue;
    visited.add(file);
    for (const item of inventory.imports.filter(
      (item) => item.file === file && item.target && !item.typeOnly,
    ))
      pending.push(item.target);
  }
  return [...visited].sort();
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== "--output")
    throw new Error("Usage: node scripts/architecture/inventory.mjs --output <file.json>");
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  const report = createInventory(root);
  const destination = resolve(args[1]);
  mkdirSync(dirname(destination), { recursive: true });
  writeFileSync(destination, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(
    `${JSON.stringify({ files: report.files.length, modules: report.modules.length, controllers: report.controllers.length, endpoints: report.endpoints.length, lifecycleHooks: report.lifecycleHooks.length, writerCandidates: report.writerCandidates.length, unresolved: report.unresolved.length })}\n`,
  );
}
