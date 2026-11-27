import { readFileSync, readdirSync, existsSync } from "node:fs";
import { resolve, dirname, relative } from "node:path";
import { createHash } from "node:crypto";
import ts from "typescript";
import { createInventory } from "./inventory.mjs";
const digest = (x) => createHash("sha256").update(x).digest("hex");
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
]);
const READS = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "count",
  "aggregate",
  "groupBy",
]);
const RAW = new Set(["$queryRaw", "$queryRawUnsafe", "$executeRaw", "$executeRawUnsafe"]);
function files(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => {
      if (e.isSymbolicLink() || ["generated", "node_modules", "dist"].includes(e.name)) return [];
      const p = resolve(dir, e.name);
      if (e.isDirectory()) return files(p);
      return /\.(ts|tsx)$/.test(e.name) && !/\.(test|spec|d)\.(ts|tsx)$/.test(e.name) ? [p] : [];
    })
    .sort();
}
function domain(file) {
  const f = file.replace(/^backend\/src\//, "").split("/")[0];
  if (["auth", "users", "roles"].includes(f)) return "identity";
  if (["control", "platform"].includes(f)) return "control-and-global-legacy";
  if (["crm", "locations", "departments"].includes(f)) return "directory";
  if (f === "subscriptions") return "subscriptions";
  if (f === "tickets") return "tickets";
  if (["messaging", "conversations", "realtime", "leads", "quick-replies", "campaigns"].includes(f))
    return f === "campaigns" ? "campaigns" : "chat";
  if (
    [
      "tasks",
      "schedules",
      "automations",
      "ai",
      "notifications",
      "login-metrics",
      "onboarding",
    ].includes(f)
  )
    return f;
  return "infrastructure";
}
function finalOwner(file) {
  if (file.includes("department-inactivity-closure")) return "chat-maintenance";
  if (file.includes("auth-session-cleanup") || file.includes("identity-session-cleanup"))
    return "identity-maintenance";
  if (file.includes("/platform/")) return "control-or-global-legacy-explicit-contract";
  return domain(file);
}
function literal(n) {
  if (!n) return null;
  if (ts.isStringLiteralLike(n)) return n.text;
  if (ts.isNumericLiteral(n)) return Number(n.text);
  if (ts.isIdentifier(n)) return { dynamic: true, kind: "Identifier", symbol: n.text };
  if (n.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (n.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (ts.isArrayLiteralExpression(n)) return n.elements.map(literal);
  return { dynamic: true, kind: ts.SyntaxKind[n.kind] };
}
function props(n) {
  return n && ts.isObjectLiteralExpression(n) ? n.properties.filter(ts.isPropertyAssignment) : [];
}
function decorators(n) {
  return (ts.canHaveDecorators(n) ? (ts.getDecorators(n) ?? []) : []).map((d) => ({
    name: (ts.isCallExpression(d.expression) ? d.expression.expression : d.expression).getText(),
    arguments: ts.isCallExpression(d.expression) ? d.expression.arguments.map(literal) : [],
  }));
}
/** Syntax-only index. No application imports, environment reads, SQL execution or network calls. */
export function createStageOneInventory(root) {
  root = resolve(root);
  const initial = createInventory(root),
    sources = new Map(),
    classes = [],
    methods = [],
    functions = [],
    operations = [],
    signals = [],
    unresolved = [];
  const backend = files(resolve(root, "backend/src")),
    frontend = files(resolve(root, "src"));
  function parse(p) {
    const text = readFileSync(p, "utf8");
    const ast = ts.createSourceFile(
      p,
      text,
      ts.ScriptTarget.Latest,
      true,
      p.endsWith("tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const file = relative(root, p).replaceAll("\\", "/");
    const src = { ast, text, file, imports: new Map() };
    sources.set(file, src);
    return src;
  }
  function at(src, n) {
    return {
      file: src.file,
      line: src.ast.getLineAndCharacterOfPosition(n.getStart(src.ast)).line + 1,
    };
  }
  function imports(src) {
    for (const s of src.ast.statements) {
      if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier)) continue;
      const spec = s.moduleSpecifier.text;
      let target = null;
      if (spec.startsWith(".") || spec.startsWith("@/")) {
        const base = spec.startsWith("@/")
          ? resolve(root, "src", spec.slice(2))
          : resolve(root, dirname(src.file), spec);
        for (const p of [
          base + ".ts",
          base + ".tsx",
          resolve(base, "index.ts"),
          resolve(base, "index.tsx"),
        ])
          if (existsSync(p)) {
            target = relative(root, p).replaceAll("\\", "/");
            break;
          }
      }
      const c = s.importClause;
      if (c?.name) src.imports.set(c.name.text, { name: "default", target, spec });
      if (c?.namedBindings && ts.isNamespaceImport(c.namedBindings))
        src.imports.set(c.namedBindings.name.text, { name: "*", target, spec });
      if (c?.namedBindings && ts.isNamedImports(c.namedBindings))
        for (const e of c.namedBindings.elements)
          src.imports.set(e.name.text, { name: e.propertyName?.text ?? e.name.text, target, spec });
    }
  }
  function dynamicImports(src) {
    function visit(n) {
      if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const value = literal(n.arguments[0]);
        let target = null;
        if (typeof value === "string") {
          const base = value.startsWith("@/")
            ? resolve(root, "src", value.slice(2))
            : value.startsWith(".")
              ? resolve(root, dirname(src.file), value)
              : null;
          if (base)
            for (const candidate of [
              base + ".ts",
              base + ".tsx",
              resolve(base, "index.ts"),
              resolve(base, "index.tsx"),
            ])
              if (existsSync(candidate)) {
                target = relative(root, candidate).replaceAll("\\", "/");
                break;
              }
          src.imports.set("@dynamic:" + n.pos, { name: "*", target, spec: value, dynamic: true });
        }
        if (!target)
          unresolved.push({
            ...at(src, n),
            kind:
              typeof value === "string" ? "unresolved-dynamic-import" : "computed-dynamic-import",
            target: typeof value === "string" ? value : "computed import expression",
            methodId: null,
          });
      }
      ts.forEachChild(n, visit);
    }
    visit(src.ast);
  }
  for (const p of [...backend, ...frontend]) {
    const src = parse(p);
    imports(src);
    dynamicImports(src);
  }
  const schema = readFileSync(resolve(root, "backend/prisma/schema.prisma"), "utf8");
  const models = [];
  for (const match of schema.matchAll(/model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
    const name = match[1],
      body = match[2];
    const table = /@@map\("([^"]+)"\)/.exec(body)?.[1] ?? name;
    const columns = [];
    for (const line of body.split("\n")) {
      const m = /^\s*(\w+)\s+([\w?\[\]]+)/.exec(line);
      if (m)
        columns.push({
          field: m[1],
          type: m[2],
          column: /@map\("([^"]+)"\)/.exec(line)?.[1] ?? m[1],
        });
    }
    models.push({ model: name, delegate: name[0].toLowerCase() + name.slice(1), table, columns });
  }
  const modelNames = new Set(models.map((m) => m.model));
  for (const model of models)
    for (const col of model.columns)
      col.relation = modelNames.has(col.type.replace(/[?\[\]]/g, ""));
  const modelByDelegate = new Map(models.map((m) => [m.delegate, m])),
    tableNames = new Set(models.map((m) => m.table));
  function addMethod(src, owner, node, name) {
    const id = `${src.file}#${owner ?? "<module>"}.${name}`;
    const record = {
      id,
      ...at(src, node),
      owner,
      name,
      domain: domain(src.file),
      proposedOwner: finalOwner(src.file),
      decorators: decorators(node),
      endLine: src.ast.getLineAndCharacterOfPosition(node.getEnd()).line + 1,
      parameters: (node.parameters ?? []).map((p) => ({
        name: p.name.getText(src.ast),
        type: p.type?.getText(src.ast) ?? null,
        decorators: decorators(p),
      })),
      calls: [],
      operations: [],
      effects: [],
      transactions: [],
      unresolved: [],
      _node: node,
      _src: src,
    };
    methods.push(record);
    return record;
  }
  for (const src of [...sources.values()].filter((s) => s.file.startsWith("backend/"))) {
    function visit(n) {
      if (ts.isClassDeclaration(n)) {
        const c = {
          name: n.name?.text ?? "<anonymous>",
          file: src.file,
          decorators: decorators(n),
          dependencies: {},
          getters: {},
        };
        for (const member of n.members) {
          if (ts.isConstructorDeclaration(member))
            for (const p of member.parameters)
              c.dependencies[p.name.getText(src.ast)] =
                p.type?.getText(src.ast)?.replace(/<.*>/, "") ?? null;
          if (ts.isGetAccessorDeclaration(member)) {
            let type = null;
            function look(x) {
              if (ts.isNewExpression(x)) type = x.expression.getText(src.ast);
              ts.forEachChild(x, look);
            }
            look(member);
            if (type) c.dependencies[member.name.getText(src.ast)] = type;
          }
          if (
            ts.isPropertyDeclaration(member) &&
            member.initializer &&
            ts.isNewExpression(member.initializer)
          )
            c.dependencies[member.name.getText(src.ast)] = member.initializer.expression.getText(
              src.ast,
            );
          if (ts.isMethodDeclaration(member) && member.body)
            addMethod(src, c.name, member, member.name.getText(src.ast));
        }
        classes.push(c);
      } else if (ts.isFunctionDeclaration(n) && n.name && n.body)
        functions.push(addMethod(src, null, n, n.name.text));
      ts.forEachChild(n, visit);
    }
    visit(src.ast);
  }
  const byClass = new Map();
  for (const c of classes) {
    const list = byClass.get(c.name) ?? [];
    list.push(c);
    byClass.set(c.name, list);
  }
  const methodMap = new Map(methods.map((m) => [m.id, m]));
  function resolveClass(src, name) {
    const imp = src.imports.get(name);
    const candidates = byClass.get(imp?.name ?? name) ?? [];
    return (
      candidates.find((c) => c.file === (imp?.target ?? src.file)) ??
      (candidates.length === 1 ? candidates[0] : null)
    );
  }
  function keys(n) {
    return props(n).map((p) => p.name.getText().replace(/^['"]|['"]$/g, ""));
  }
  for (const m of methods) {
    const src = m._src,
      c = classes.find((c) => c.file === m.file && c.name === m.owner);
    const bindings = new Map(),
      counts = new Map();
    function collectBindings(n) {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name)) {
        counts.set(n.name.text, (counts.get(n.name.text) ?? 0) + 1);
        if (
          n.initializer &&
          ts.isVariableDeclarationList(n.parent) &&
          n.parent.flags & ts.NodeFlags.Const
        )
          bindings.set(n.name.text, n.initializer.getText(src.ast));
      }
      if (ts.isParameter(n) && ts.isIdentifier(n.name))
        counts.set(n.name.text, (counts.get(n.name.text) ?? 0) + 1);
      ts.forEachChild(n, collectBindings);
    }
    collectBindings(m._node);
    function walk(n) {
      if (n !== m._node && ts.isFunctionDeclaration(n)) return;
      const expr = ts.isCallExpression(n)
        ? n.expression
        : ts.isTaggedTemplateExpression(n)
          ? n.tag
          : null;
      if (expr) {
        const name = ts.isPropertyAccessExpression(expr)
          ? expr.name.text
          : ts.isIdentifier(expr)
            ? expr.text
            : null;
        const target = expr.getText(src.ast);
        const args = ts.isCallExpression(n) ? [...n.arguments] : [n.template];
        let model = null;
        if (ts.isPropertyAccessExpression(expr) && ts.isPropertyAccessExpression(expr.expression))
          model = modelByDelegate.get(expr.expression.name.text);
        if (model && (WRITES.has(name) || READS.has(name))) {
          const options = args[0];
          const groups = {};
          for (const p of props(options))
            if (["data", "where", "select", "include", "orderBy"].includes(p.name.getText()))
              groups[p.name.getText()] = keys(p.initializer);
          const op = {
            id: "DB-" + digest(m.id + ":" + n.pos).slice(0, 16),
            ...at(src, n),
            methodId: m.id,
            kind: WRITES.has(name) ? "write" : "read",
            operation: name,
            receiver: expr.expression.getText(src.ast),
            model: model.model,
            tables: [model.table],
            columnsByClause: groups,
            projection: groups.select?.length
              ? "explicit-candidate"
              : "all-scalars-unless-query-helper",
            defaultScalarColumns: model.columns.filter((c) => !c.relation).map((c) => c.column),
            relationTableCandidates: model.columns
              .filter((c) => c.relation)
              .map((c) => ({ field: c.field, relatedModel: c.type.replace(/[?\[\]]/g, "") })),
            certainty: "literal-prisma-delegate-candidate",
            raw: false,
          };
          operations.push(op);
          m.operations.push(op.id);
          const queryHelper =
            (options &&
              (!ts.isObjectLiteralExpression(options) ||
                options.properties.some((p) => ts.isSpreadAssignment(p)))) ||
            props(options).some(
              (p) =>
                ["include", "select", "data"].includes(p.name.getText()) &&
                (!ts.isObjectLiteralExpression(p.initializer) ||
                  p.name.getText() === "include" ||
                  props(p.initializer).some((v) => ts.isObjectLiteralExpression(v.initializer))),
            );
          if (queryHelper) {
            const gap = {
              ...at(src, n),
              kind: "prisma-relational-or-query-helper",
              target: expr.getText(src.ast),
              methodId: m.id,
            };
            m.unresolved.push(gap);
            unresolved.push(gap);
          }
        } else if (RAW.has(name)) {
          const raw = args.map((a) => a.getText(src.ast)).join(" ");
          const tables = [
            ...new Set(
              [
                ...raw.matchAll(
                  /\b(?:FROM|JOIN|UPDATE|INTO|TRUNCATE(?:\s+TABLE)?)\s+(?:"?\w+"?\.)?"?([A-Za-z_]\w*)"?/gi,
                ),
              ]
                .map((x) => x[1])
                .filter((x) => tableNames.has(x)),
            ),
          ];
          const dynamic = raw.includes("${") || args.some((a) => ts.isIdentifier(a));
          const op = {
            id: "SQL-" + digest(m.id + ":" + n.pos).slice(0, 16),
            ...at(src, n),
            methodId: m.id,
            kind: /\b(INSERT|UPDATE|DELETE|TRUNCATE)\b/i.test(raw)
              ? "write-candidate"
              : "read-or-helper-candidate",
            operation: name,
            receiver: expr.expression.getText(src.ast),
            tables,
            columnsByClause: {},
            raw: true,
            sqlFingerprint: digest(raw),
            dynamic,
            locks: [
              ...new Set(
                raw.match(/FOR\s+(?:UPDATE|SHARE)|pg_(?:try_)?advisory_\w+|SKIP LOCKED/gi) ?? [],
              ),
            ],
            certainty: "raw-sql-requires-contract-review",
          };
          operations.push(op);
          m.operations.push(op.id);
          const gap = {
            ...at(src, n),
            kind: "raw-sql-columns-and-interpolation",
            target: name,
            methodId: m.id,
          };
          m.unresolved.push(gap);
          unresolved.push(gap);
        }
        if (name === "$transaction") {
          m.transactions.push({
            ...at(src, n),
            kind: "prisma-transaction",
            nestedCallsRequireSameTransactionProof: true,
          });
        }
        let resolved = null;
        if (
          ts.isPropertyAccessExpression(expr) &&
          expr.expression.kind === ts.SyntaxKind.ThisKeyword
        )
          resolved = methodMap.get(`${m.file}#${m.owner}.${name}`);
        else if (
          ts.isPropertyAccessExpression(expr) &&
          ts.isPropertyAccessExpression(expr.expression) &&
          expr.expression.expression.kind === ts.SyntaxKind.ThisKeyword
        ) {
          const dep = c?.dependencies[expr.expression.name.text];
          const cls = dep ? resolveClass(src, dep) : null;
          if (cls) resolved = methodMap.get(`${cls.file}#${cls.name}.${name}`);
          if (
            !resolved &&
            !model &&
            !RAW.has(name) &&
            ![
              "get",
              "set",
              "log",
              "warn",
              "error",
              "debug",
              "info",
              "has",
              "delete",
              "add",
              "clear",
            ].includes(name)
          ) {
            const gap = {
              ...at(src, n),
              kind: "injected-or-runtime-dispatch",
              target,
              methodId: m.id,
            };
            m.unresolved.push(gap);
            unresolved.push(gap);
          }
        } else if (ts.isIdentifier(expr)) {
          const imp = src.imports.get(name);
          resolved = functions.find(
            (f) => f.name === (imp?.name ?? name) && f.file === (imp?.target ?? src.file),
          );
        }
        if (!resolved && !model && !RAW.has(name)) {
          let canonical = target;
          const first = /^([A-Za-z_$][\w$]*)(\.|$)/.exec(target)?.[1];
          if (first && counts.get(first) === 1 && bindings.has(first))
            canonical = bindings.get(first) + target.slice(first.length);
          const injected = /^this\.([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)$/.exec(canonical);
          if (injected) {
            const dep = c?.dependencies[injected[1]];
            const direct = dep ? resolveClass(src, dep) : null;
            const alternatives = direct
              ? [direct]
              : [...(dep ?? "").matchAll(/[A-Za-z_$][\w$]*/g)]
                  .map((x) => resolveClass(src, x[0]))
                  .filter(Boolean);
            if (alternatives.length === 1)
              resolved = methodMap.get(
                `${alternatives[0].file}#${alternatives[0].name}.${injected[2]}`,
              );
          }
          const native = new Set([
            "get",
            "set",
            "map",
            "filter",
            "find",
            "sort",
            "then",
            "catch",
            "toString",
            "has",
            "push",
            "join",
            "replace",
            "replaceAll",
            "split",
            "parse",
            "toLowerCase",
            "toUpperCase",
            "includes",
            "reduce",
            "forEach",
            "concat",
            "slice",
            "at",
            "add",
            "delete",
            "clear",
            "json",
            "blob",
            "text",
            "finally",
          ]);
          const relevant =
            bindings.has(first) ||
            src.imports.get(first)?.target ||
            methods.some((item) => item.name === name) ||
            WRITES.has(name) ||
            READS.has(name);
          if (!resolved && relevant && !native.has(name) && !target.startsWith("this.")) {
            const gap = {
              ...at(src, n),
              kind: "local-alias-or-delegated-call",
              target,
              methodId: m.id,
            };
            m.unresolved.push(gap);
            unresolved.push(gap);
          }
        }
        if (resolved) m.calls.push(resolved.id);
        if (
          [
            "fetch",
            "setInterval",
            "setTimeout",
            "emit",
            "publish",
            "sendMail",
            "sendMessage",
            "addBulk",
            "dispatchMessage",
            "dispatchPending",
            "writeFile",
            "unlink",
            "deleteObject",
            "putObject",
          ].includes(name) ||
          (/evolution|storage|queue|smtp|realtime/i.test(target) &&
            ["send", "add", "remove", "delete", "upload", "download", "emitToTenant"].includes(
              name,
            ))
        ) {
          const signal = {
            id: "FX-" + digest(m.id + ":" + n.pos).slice(0, 16),
            ...at(src, n),
            methodId: m.id,
            operation: name,
            target,
            classification: "candidate-not-delivery-proof",
          };
          m.effects.push(signal.id);
          signals.push(signal);
        }
      }
      ts.forEachChild(n, walk);
    }
    walk(m._node.body ?? m._node);
    m.calls = [...new Set(m.calls)];
  }
  for (const src of [...sources.values()].filter((s) => s.file.startsWith("backend/"))) {
    function audit(n) {
      const expr = ts.isCallExpression(n)
        ? n.expression
        : ts.isTaggedTemplateExpression(n)
          ? n.tag
          : null;
      if (expr && ts.isPropertyAccessExpression(expr) && RAW.has(expr.name.text)) {
        const loc = at(src, n);
        if (!operations.some((o) => o.raw && o.file === loc.file && o.line === loc.line)) {
          const gap = {
            ...loc,
            kind: "unindexed-raw-callable",
            target: expr.getText(src.ast),
            methodId: null,
          };
          unresolved.push(gap);
          operations.push({
            id: "SQL-UNINDEXED-" + digest(src.file + ":" + n.pos).slice(0, 16),
            ...loc,
            methodId: null,
            kind: "unknown-raw-operation",
            operation: expr.name.text,
            tables: [],
            raw: true,
            sqlFingerprint: digest(n.getText(src.ast)),
            certainty: "named-gap-unindexed-callable",
          });
        }
      }
      ts.forEachChild(n, audit);
    }
    audit(src.ast);
  }
  function closure(id) {
    const visited = new Set(),
      pending = [id];
    while (pending.length) {
      const key = pending.pop();
      if (visited.has(key)) continue;
      visited.add(key);
      for (const c of methodMap.get(key)?.calls ?? []) pending.push(c);
    }
    return [...visited].sort();
  }
  const opMap = new Map(operations.map((o) => [o.id, o]));
  const commands = initial.endpoints.map((ep, index) => {
    const key = `${ep.file}#${ep.controller}.${ep.handler}`,
      reachable = closure(key),
      ops = reachable.flatMap((k) => methodMap.get(k)?.operations ?? []).map((k) => opMap.get(k));
    const gaps = reachable.flatMap((k) => methodMap.get(k)?.unresolved ?? []);
    const method = methodMap.get(key);
    return {
      id: "HTTP-" + digest(key + ep.method).slice(0, 16),
      ...ep,
      declaredOwner: domain(ep.file),
      proposedOwner: finalOwner(ep.file),
      handlerMethodId: key,
      parameters: method?.parameters ?? [],
      reachableMethods: reachable,
      dbOperations: [...new Set(ops.map((o) => o.id))],
      tables: [...new Set(ops.flatMap((o) => o.tables))].sort(),
      transactionCandidates: reachable.flatMap((k) => methodMap.get(k)?.transactions ?? []),
      externalEffectCandidates: [
        ...new Set(reachable.flatMap((k) => methodMap.get(k)?.effects ?? [])),
      ],
      authorization: {
        classMetadata: ep.classMetadata,
        methodMetadata: ep.methodMetadata,
        status: "declared-metadata-not-runtime-authorization-proof",
      },
      gapIds: [
        ...new Set(
          gaps.map(
            (g) =>
              "GAP-" + digest(g.file + ":" + g.line + ":" + g.kind + ":" + g.target).slice(0, 16),
          ),
        ),
      ],
      reviewStatus: gaps.length
        ? "named-follow-up-required"
        : "static-trace-no-dynamic-gap-detected",
      runtimeRegistrationProven: false,
      index,
    };
  });
  // Generated router metadata provides public fullPath, including pathless-ID underscores.
  const tree = sources.get("src/routeTree.gen.ts");
  const publicPaths = new Map();
  if (tree) {
    function walk(n) {
      if (ts.isInterfaceDeclaration(n) && n.name.text === "FileRoutesByPath")
        for (const member of n.members) {
          if (!ts.isPropertySignature(member) || !ts.isTypeLiteralNode(member.type)) continue;
          const id = literal(member.name);
          for (const p of member.type.members)
            if (
              ts.isPropertySignature(p) &&
              p.name.getText() === "fullPath" &&
              ts.isLiteralTypeNode(p.type)
            )
              publicPaths.set(id, literal(p.type.literal));
        }
      ts.forEachChild(n, walk);
    }
    walk(tree.ast);
  }
  const uiEdges = [];
  for (const src of [...sources.values()].filter((s) => s.file.startsWith("src/")))
    for (const imp of src.imports.values())
      if (imp.target && !uiEdges.some((e) => e.file === src.file && e.target === imp.target))
        uiEdges.push({ file: src.file, target: imp.target });
  function uiClosure(file) {
    const seen = new Set(),
      todo = [file];
    while (todo.length) {
      const f = todo.pop();
      if (seen.has(f)) continue;
      seen.add(f);
      for (const e of uiEdges.filter((e) => e.file === f)) todo.push(e.target);
    }
    return [...seen].sort();
  }
  const uiCandidates = [],
    routes = [];
  for (const src of [...sources.values()].filter(
    (s) => s.file.startsWith("src/") && s.file !== "src/routeTree.gen.ts",
  )) {
    function walk(n) {
      if (
        ts.isCallExpression(n) &&
        ts.isIdentifier(n.expression) &&
        (n.expression.text === "createFileRoute" ||
          src.imports.get(n.expression.text)?.name === "createFileRoute")
      ) {
        const id = literal(n.arguments[0]);
        routes.push({
          id: "UI-" + digest(src.file).slice(0, 16),
          ...at(src, n),
          declaredRouteId: id,
          publicUrl: publicPaths.get(id) ?? null,
          publicUrlSource: "generated-FileRoutesByPath.fullPath",
          ownerProposal: src.file.includes("admin")
            ? "control"
            : src.file.includes("assinaturas")
              ? "subscriptions"
              : src.file.includes("chamados")
                ? "tickets"
                : src.file.includes("login")
                  ? "identity"
                  : src.file.includes("inbox") || src.file.includes("atendimento")
                    ? "chat"
                    : "shared-route-review",
          importsClosure: uiClosure(src.file),
          routeOptionKeys: props(
            ts.isCallExpression(n.parent) && n.parent.expression === n
              ? n.parent.arguments[0]
              : null,
          ).map((p) => p.name.getText()),
          outletMarker: src.text.includes("<Outlet"),
          authorizationSource:
            "src/lib/session.ts and shell guards; OR semantics for listed route permissions",
          visualReference: "UI-VISUAL-REFERENCE-" + digest(src.file).slice(0, 12),
          visualRuntimeProven: false,
        });
      }
      if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
        const tag = n.tagName.getText(src.ast);
        if (tag === "form")
          uiCandidates.push({
            ...at(src, n),
            kind: "form-element",
            tag,
            reviewId: "UI-REVIEW-" + digest(src.file + ":" + n.pos + ":form").slice(0, 14),
          });
        for (const attr of n.attributes.properties) {
          if (ts.isJsxSpreadAttribute(attr)) {
            uiCandidates.push({
              ...at(src, attr),
              kind: "spread-props-needs-review",
              tag,
              reviewId: "UI-REVIEW-" + digest(src.file + ":" + attr.pos + ":spread").slice(0, 14),
            });
            continue;
          }
          const name = attr.name.getText(src.ast);
          if (/^on[A-Z]/.test(name) || ["form", "to", "href"].includes(name) || tag === "form") {
            uiCandidates.push({
              ...at(src, attr),
              value:
                attr.initializer && ts.isStringLiteral(attr.initializer)
                  ? attr.initializer.text
                  : attr.initializer && ts.isJsxExpression(attr.initializer)
                    ? literal(attr.initializer.expression)
                    : null,
              kind:
                tag === "form"
                  ? "form"
                  : name.startsWith("on")
                    ? "delegated-action"
                    : name === "to" || name === "href"
                      ? "navigation"
                      : "form-association",
              tag,
              attribute: name,
              expressionKind: attr.initializer ? ts.SyntaxKind[attr.initializer.kind] : null,
              reviewId: "UI-REVIEW-" + digest(src.file + ":" + attr.pos).slice(0, 14),
            });
          }
        }
      }
      if (ts.isCallExpression(n)) {
        const target = n.expression.getText(src.ast);
        const callName = ts.isIdentifier(n.expression)
          ? (src.imports.get(n.expression.text)?.name ?? n.expression.text)
          : ts.isPropertyAccessExpression(n.expression)
            ? n.expression.name.text
            : null;
        const explicitCalls = new Set([
          "apiRequest",
          "centralApiRequest",
          "navigate",
          "redirect",
          "useSearch",
          "useParams",
          "useQuery",
          "useMutation",
        ]);
        const apiCall = /^[A-Za-z_$][\w$]*Api(?:\.[A-Za-z_$][\w$]*)*$/.test(target);
        const navigation = /^(?:window\.)?location\.(?:assign|replace)$/.test(target);
        if (apiCall || explicitCalls.has(callName) || navigation) {
          uiCandidates.push({
            ...at(src, n),
            kind:
              navigation || ["redirect", "navigate"].includes(callName)
                ? "navigation-call"
                : ["useSearch", "useParams"].includes(callName)
                  ? "search-params-contract"
                  : "api-or-query-call",
            target,
            firstArgument: literal(n.arguments[0]),
            navigationTo: props(n.arguments[0])
              .filter((p) => p.name.getText() === "to")
              .map((p) => literal(p.initializer)),
            reviewId:
              "UI-REVIEW-" +
              digest(src.file + ":" + n.pos + ":" + n.end + ":" + ts.SyntaxKind[n.kind]).slice(
                0,
                14,
              ),
          });
        }
      }
      if (
        ts.isBinaryExpression(n) &&
        /^(?:window\.)?location(?:\.href)?$/.test(n.left.getText(src.ast))
      )
        uiCandidates.push({
          ...at(src, n),
          kind: "navigation-assignment",
          target: n.left.getText(src.ast),
          value: literal(n.right),
          reviewId: "UI-REVIEW-" + digest(src.file + ":" + n.pos + ":nav").slice(0, 14),
        });
      if (ts.isNewExpression(n) && n.expression.getText(src.ast) === "URL")
        uiCandidates.push({
          ...at(src, n),
          kind: "url-construction-candidate",
          firstArgument: literal(n.arguments?.[0]),
          reviewId: "UI-REVIEW-" + digest(src.file + ":" + n.pos + ":url").slice(0, 14),
        });
      if (
        ts.isTemplateExpression(n) &&
        /permission|read|update|delete|create/.test(n.getText(src.ast))
      )
        uiCandidates.push({
          ...at(src, n),
          kind: "computed-permission-or-template-needs-review",
          reviewId:
            "UI-REVIEW-" +
            digest(src.file + ":" + n.pos + ":" + n.end + ":" + ts.SyntaxKind[n.kind]).slice(0, 14),
        });
      ts.forEachChild(n, walk);
    }
    walk(src.ast);
  }
  for (const route of routes) {
    route.directNavigation = uiCandidates.filter(
      (x) => x.file === route.file && ["navigation", "navigation-call"].includes(x.kind),
    );
    route.importsAreCandidateReachabilityNotUsageProof = true;
    const related = uiCandidates.filter((x) => route.importsClosure.includes(x.file));
    route.actionReferences = related.map((x) => x.reviewId).filter(Boolean);
    route.forms = related
      .filter((x) => x.kind === "form" || x.kind === "form-element")
      .map((x) => ({ file: x.file, line: x.line }));
    route.namedGaps = [
      route.visualReference,
      ...(route.publicUrl === null ? ["UI-INV-DYNAMIC-ROUTE-" + route.id] : []),
    ];
  }
  const sessionSource = sources.get("src/lib/session.ts");
  const routePermissions = [];
  if (sessionSource) {
    const constants = new Map();
    for (const st of sessionSource.ast.statements)
      if (ts.isVariableStatement(st))
        for (const d of st.declarationList.declarations)
          if (ts.isIdentifier(d.name)) constants.set(d.name.text, d.initializer);
    function value(n) {
      if (n && ts.isIdentifier(n) && constants.has(n.text)) return literal(constants.get(n.text));
      return literal(n);
    }
    const object = constants.get("TENANT_ROUTE_PERMISSIONS");
    for (const p of props(object)) {
      const prefix = ts.isComputedPropertyName(p.name) ? value(p.name.expression) : literal(p.name);
      routePermissions.push({
        prefix,
        anyOf: literal(p.initializer),
        semantics: "OR",
        ...at(sessionSource, p),
      });
    }
  }
  for (const route of routes) {
    const targets = route.directNavigation
      .flatMap((x) => (typeof x.value === "string" ? [x.value] : (x.navigationTo ?? [])))
      .filter((x) => typeof x === "string");
    route.redirectOrNavigationTargets = [...new Set(targets)];
    const url = route.publicUrl;
    const match = routePermissions
      .filter(
        (p) =>
          typeof p.prefix === "string" &&
          (p.prefix === "/" ? url === "/" : url === p.prefix || url?.startsWith(p.prefix + "/")),
      )
      .sort((a, b) => b.prefix.length - a.prefix.length)[0];
    route.permissionContract = match ?? {
      source: "route/shell/platform or public credential flow",
      namedGap: "UI-AUTH-" + route.id,
    };
  }
  const gaps = [
    ...new Map(
      unresolved.map((g) => {
        const id =
          "GAP-" + digest(g.file + ":" + g.line + ":" + g.kind + ":" + g.target).slice(0, 16);
        return [
          id,
          {
            id,
            ...g,
            owner: finalOwner(g.file),
            action:
              "Review this exact call/SQL boundary with contract tests before cutting its domain; no runtime proof inferred.",
          },
        ];
      }),
    ).values(),
  ];
  return {
    schemaVersion: 1,
    scope: "syntax-inventory-with-explicit-dynamic-and-runtime-gaps",
    initialInventory: initial,
    sourceFiles: [...sources.values()].map((s) => ({ file: s.file, sha256: digest(s.text) })),
    models,
    commands,
    classDependencies: classes,
    methods: methods.map(({ _node, _src, ...rest }) => rest),
    operations,
    signals,
    gaps,
    ui: { routes, routePermissions, actions: uiCandidates, imports: uiEdges },
    limitations: [
      "Declared decorators do not prove effective guard or runtime route registration.",
      "Prisma delegates are static candidates; raw SQL columns/interpolations, DI aliases, computed dispatch and helper scope have individually named gaps.",
      "UI forms/actions are candidates through imports closure, including pathless helper files; visual references require runtime captures.",
      "Proposed owners organize extraction and do not transfer authority, transactions, writers or consumers.",
    ],
  };
}
