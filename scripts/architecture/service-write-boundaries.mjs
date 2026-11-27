import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { domainFolders } from "./cross-domain-imports.mjs";
const root = resolve(fileURLToPath(new URL("../../backend/src", import.meta.url)));
const mutations = new Set([
  "create",
  "createMany",
  "createManyAndReturn",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "delete",
  "deleteMany",
  "upsert",
]);
const technicalOwners = new Set([
  "event-infrastructure",
  "realtime-infrastructure",
  "processor-ownership",
  "technical-protocol-numbering",
]);
const ownership = JSON.parse(
  readFileSync(new URL("./service-data-ownership.json", import.meta.url)),
);
const modelOwners = Object.fromEntries(
  ownership.tables.map((row) => [
    row.model[0].toLowerCase() + row.model.slice(1),
    row.logicalOwner,
  ]),
);
const tableOwners = Object.fromEntries(
  ownership.tables.map((row) => [row.table, row.logicalOwner]),
);

const schema = readFileSync(new URL("../../backend/prisma/schema.prisma", import.meta.url), "utf8");
const relations = {};
for (const [, model, body] of schema.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
  const delegate = model[0].toLowerCase() + model.slice(1);
  relations[delegate] = {};
  for (const [, field, type] of body.matchAll(/^\s+(\w+)\s+(\w+)(?:\[\]|\?)?(?:\s|$)/gm)) {
    const target = type[0].toLowerCase() + type.slice(1);
    if (modelOwners[target]) relations[delegate][field] = target;
  }
}

/** Source ownership guard, distinct from database permissions and tenant authorization.
 * Cross-domain business writes must be implemented by the owning participant.
 * Shared technical outbox/protocol participants are constrained separately by SQL profiles.
 * This syntactic guard does not replace runtime tests, raw-SQL review or tenant checks.
 */
export function assertOwnedBusinessWrites(
  files,
  ts,
  sourceRoot = root,
  owners = modelOwners,
  checker,
) {
  let checked = 0;
  for (const file of files) {
    const path = relative(sourceRoot, file.fileName).replaceAll("\\", "/");
    if (path.startsWith("../") || path.startsWith("generated/")) continue;
    const owner = domainFolders[path.split("/")[0]];
    if (!owner) continue;
    const property = (node) =>
      ts.isIdentifier(node) || ts.isStringLiteral(node) ? node.text : null;
    const approvedNestedFragment = (expression) => {
      if (
        !checker ||
        path !== "conversations/groups.controller.ts" ||
        !ts.isCallExpression(expression)
      )
        return false;
      let symbol = checker.getSymbolAtLocation(expression.expression);
      if (symbol?.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
      return (
        symbol?.getName() === "groupContactNameMutation" &&
        symbol
          .getDeclarations()
          ?.some(
            (declaration) =>
              relative(sourceRoot, declaration.getSourceFile().fileName).replaceAll("\\", "/") ===
              "directory/group-contact.participant.ts",
          )
      );
    };
    const nested = (node, model, inData = false) => {
      if (ts.isArrayLiteralExpression(node)) {
        for (const element of node.elements) nested(element, model, inData);
      } else if (ts.isObjectLiteralExpression(node)) {
        for (const item of node.properties) {
          if (!ts.isPropertyAssignment(item)) continue;
          const key = property(item.name);
          const target = inData ? relations[model]?.[key] : null;
          if (
            target &&
            !ts.isObjectLiteralExpression(item.initializer) &&
            owners[target] !== owner &&
            !technicalOwners.has(owners[target])
          ) {
            if (target !== "contact" || !approvedNestedFragment(item.initializer))
              throw Error("FOREIGN_NESTED_FRAGMENT_REVIEW_REQUIRED:" + path + ":" + target);
          } else if (target && ts.isObjectLiteralExpression(item.initializer)) {
            for (const operation of item.initializer.properties) {
              if (!ts.isPropertyAssignment(operation)) continue;
              const verb = property(operation.name);
              if (mutations.has(verb) || verb === "connectOrCreate") {
                if (owners[target] !== owner && !technicalOwners.has(owners[target]))
                  throw Error(
                    "FOREIGN_NESTED_WRITE_REQUIRES_OWNER_PARTICIPANT:" + path + ":" + target,
                  );
                nested(operation.initializer, target, verb === "create");
              }
            }
          } else if (["data", "create", "update"].includes(key))
            nested(item.initializer, model, true);
        }
      }
    };
    const aliases = new Map();
    const delegateName = (node) => {
      if (checker) {
        const symbol = checker.getTypeAtLocation(node).getSymbol()?.getName();
        if (symbol?.endsWith("Delegate")) {
          const model = symbol.slice(0, -"Delegate".length);
          const name = model[0]?.toLowerCase() + model.slice(1);
          if (owners[name]) return name;
        }
      }
      if (ts.isPropertyAccessExpression(node) && owners[node.name.text]) return node.name.text;
      if (ts.isIdentifier(node)) return aliases.get(node.text);
    };
    const collectAliases = (node) => {
      if (ts.isVariableDeclaration(node) && node.initializer) {
        if (ts.isIdentifier(node.name)) {
          const delegate = delegateName(node.initializer);
          if (delegate) aliases.set(node.name.text, delegate);
        } else if (ts.isObjectBindingPattern(node.name)) {
          for (const binding of node.name.elements) {
            const name = binding.propertyName ?? binding.name;
            if (ts.isIdentifier(name) && owners[name.text] && ts.isIdentifier(binding.name))
              aliases.set(binding.name.text, name.text);
          }
        }
      }
      ts.forEachChild(node, collectAliases);
    };
    ts.forEachChild(file, collectAliases);
    const visit = (node) => {
      if (
        ts.isTaggedTemplateExpression(node) &&
        /\.(?:sql|\$(?:execute|query)Raw(?:Unsafe)?)$/.test(node.tag.getText(file))
      ) {
        const sql = node.template.getText(file);
        for (const [, table] of sql.matchAll(
          /\b(?:UPDATE|INSERT\s+INTO|DELETE\s+FROM)\s+(?:"?public"?\.)?"?([a-z_][a-z0-9_]*)"?/gi,
        )) {
          const target = tableOwners[table];
          if (target && target !== owner && !technicalOwners.has(target))
            throw Error("FOREIGN_RAW_WRITE_REQUIRES_OWNER_PARTICIPANT:" + path + ":" + table);
        }
      }
      if (
        ts.isCallExpression(node) &&
        (ts.isPropertyAccessExpression(node.expression) ||
          ts.isElementAccessExpression(node.expression))
      ) {
        const delegate = node.expression.expression;
        const method = ts.isPropertyAccessExpression(node.expression)
          ? node.expression.name.text
          : ts.isStringLiteral(node.expression.argumentExpression)
            ? node.expression.argumentExpression.text
            : null;
        const name = delegateName(delegate);
        if (name) {
          if (method === null) throw Error("COMPUTED_BUSINESS_MUTATION_REVIEW_REQUIRED:" + path);
          if (mutations.has(method)) {
            const target = owners[name];
            checked += 1;
            if (owner !== target && !technicalOwners.has(target))
              throw Error(
                "FOREIGN_BUSINESS_WRITE_REQUIRES_OWNER_PARTICIPANT:" +
                  path +
                  ":" +
                  name +
                  "." +
                  method,
              );
            for (const argument of node.arguments) nested(argument, name);
          }
        } else if (
          ts.isElementAccessExpression(delegate) &&
          (method === null || mutations.has(method))
        ) {
          throw Error("COMPUTED_BUSINESS_MUTATION_REVIEW_REQUIRED:" + path);
        }
      }
      ts.forEachChild(node, visit);
    };
    ts.forEachChild(file, visit);
  }
  return { checked, sqlIsolationClaim: false };
}
