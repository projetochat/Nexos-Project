import { readFileSync } from "node:fs";
import { resolve, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(fileURLToPath(new URL("../../", import.meta.url)));
export const domainFolders = Object.freeze({
  ai: "chat",
  calls: "chat",
  "bot-flows": "chat",
  telemetry: "telemetry",
  auth: "identity",
  users: "identity",
  roles: "identity",
  control: "control",
  platform: "control",
  crm: "directory",
  departments: "directory",
  directory: "directory",
  locations: "directory",
  conversations: "chat",
  messaging: "chat",
  leads: "chat",
  "quick-replies": "chat",
  onboarding: "chat",
  tickets: "tickets",
  campaigns: "campaigns",
  subscriptions: "subscriptions",
  tasks: "tasks",
  schedules: "tasks",
  automations: "tasks",
  notifications: "tasks",
  operations: "tasks",
  realtime: "realtime",
  "login-metrics": "login-metrics",
});
const technicalFolders = new Set([
  "common",
  "config",
  "contracts",
  "email",
  "generated",
  "health",
  "homologation",
  "prisma",
  "processing",
  "queue",
  "service-composition",
]);
function domain(path) {
  if (!path.replaceAll("\\", "/").includes("/") && path.includes(".")) return null;
  const folder = path.replaceAll("\\", "/").split("/")[0];
  if (domainFolders[folder]) return domainFolders[folder];
  if (technicalFolders.has(folder) || folder.endsWith(".ts")) return null;
  throw Error("SOURCE_DOMAIN_REVIEW_REQUIRED:" + folder);
}
export function collectCrossDomainImports(files, ts, sourceRoot = resolve(root, "backend/src")) {
  const edges = [];
  for (const file of files) {
    const from = relative(sourceRoot, file.fileName).replaceAll("\\", "/");
    if (from.startsWith("../")) continue;
    const fromDomain = domain(from);
    const add = (specifier, symbols, typeOnly) => {
      if (!specifier.startsWith(".")) return;
      const to = relative(sourceRoot, resolve(dirname(file.fileName), specifier))
        .replaceAll("\\", "/")
        .replace(/\.ts$/, "");
      if (to.startsWith("../")) return;
      const toDomain = domain(to);
      if (!toDomain || fromDomain === toDomain) return;
      edges.push({ from, to, symbols: [...symbols].sort(), typeOnly });
    };
    for (const statement of file.statements) {
      if (
        ts.isImportEqualsDeclaration(statement) &&
        ts.isExternalModuleReference(statement.moduleReference)
      ) {
        const expression = statement.moduleReference.expression;
        if (!expression || !ts.isStringLiteral(expression))
          throw Error("DYNAMIC_MODULE_DEPENDENCY_REVIEW_REQUIRED:" + from);
        add(expression.text, ["*require"], statement.isTypeOnly);
      }
      if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
        const clause = statement.importClause,
          bindings = clause?.namedBindings;
        const names = [];
        if (clause?.name) names.push("default");
        if (bindings && ts.isNamedImports(bindings))
          for (const item of bindings.elements) names.push((item.propertyName ?? item.name).text);
        else if (bindings) names.push("*");
        const typeOnly = Boolean(
          clause?.isTypeOnly ||
          (bindings &&
            ts.isNamedImports(bindings) &&
            !clause?.name &&
            bindings.elements.length &&
            bindings.elements.every((item) => item.isTypeOnly)),
        );
        add(statement.moduleSpecifier.text, names, typeOnly);
      }
      if (
        ts.isExportDeclaration(statement) &&
        statement.moduleSpecifier &&
        ts.isStringLiteral(statement.moduleSpecifier)
      ) {
        const names =
          statement.exportClause && ts.isNamedExports(statement.exportClause)
            ? statement.exportClause.elements.map((item) => (item.propertyName ?? item.name).text)
            : ["*"];
        add(statement.moduleSpecifier.text, names, statement.isTypeOnly);
      }
    }
    const visit = (node) => {
      if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === "require"))
      ) {
        if (node.arguments.length && ts.isStringLiteral(node.arguments[0]))
          add(node.arguments[0].text, ["*dynamic"], false);
        else throw Error("DYNAMIC_MODULE_DEPENDENCY_REVIEW_REQUIRED:" + from);
      }
      ts.forEachChild(node, visit);
    };
    ts.forEachChild(file, visit);
  }
  return edges.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
export function assertCrossDomainImports(
  files,
  ts,
  policy = JSON.parse(
    readFileSync(new URL("./cross-domain-imports.json", import.meta.url), "utf8"),
  ),
  sourceRoot,
) {
  if (policy.schemaVersion !== 1 || !Array.isArray(policy.edges))
    throw Error("IMPORT_BOUNDARY_POLICY_REQUIRED");
  const accepted = new Set(
    policy.edges.map((edge) =>
      JSON.stringify({
        from: edge.from,
        to: edge.to,
        symbols: edge.symbols,
        typeOnly: edge.typeOnly,
      }),
    ),
  );
  const observed = collectCrossDomainImports(files, ts, sourceRoot);
  for (const edge of observed)
    if (!accepted.has(JSON.stringify(edge)))
      throw Error("CROSS_DOMAIN_IMPORT_REVIEW_REQUIRED:" + edge.from + "->" + edge.to);
  return {
    checked: observed.length,
    residualBusinessImportsRemain: policy.residualBusinessImportsRemain,
  };
}
