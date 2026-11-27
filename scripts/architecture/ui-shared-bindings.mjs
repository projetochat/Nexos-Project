import ts from "typescript";

/** Structural bindings from emitted JavaScript only. Namespace markers do not certify dynamic members. */
export function collectRequiredHostExports(chunks, sharedImports) {
  const bindings = new Map(sharedImports.map((specifier) => [specifier, new Set()]));
  const add = (specifier, name) => bindings.get(specifier)?.add(name);
  for (const { path, code } of chunks) {
    const fileName = "/__trixus_emitted_ui__/" + path;
    const source = ts.createSourceFile(
      fileName,
      code,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.JS,
    );
    if (source.parseDiagnostics.length) throw Error("UI_SHARED_BINDINGS_JS_PARSE_FAILED:" + path);
    const namespaces = new Map();
    for (const node of source.statements) {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const specifier = node.moduleSpecifier.text;
        if (!bindings.has(specifier)) continue;
        if (node.importClause?.name) add(specifier, "default");
        const names = node.importClause?.namedBindings;
        if (names && ts.isNamedImports(names))
          for (const item of names.elements) add(specifier, (item.propertyName ?? item.name).text);
        else if (names && ts.isNamespaceImport(names)) {
          namespaces.set(names.name, specifier);
          add(specifier, "*");
        }
      }
      if (
        ts.isExportDeclaration(node) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        const specifier = node.moduleSpecifier.text;
        if (node.exportClause && ts.isNamedExports(node.exportClause))
          for (const item of node.exportClause.elements)
            add(specifier, (item.propertyName ?? item.name).text);
        else add(specifier, "*");
      }
    }
    // Minified chunks reuse short identifiers in nested scopes. Resolve the import
    // symbol so a parameter named like a namespace never becomes an SDK requirement.
    let checker;
    const namespaceSymbols = new Map();
    if (namespaces.size) {
      const options = {
        allowJs: true,
        noLib: true,
        noResolve: true,
        target: ts.ScriptTarget.Latest,
      };
      const host = ts.createCompilerHost(options);
      host.getSourceFile = (name) => (name === fileName ? source : undefined);
      host.getCurrentDirectory = () => "/";
      host.fileExists = (name) => name === fileName;
      host.readFile = (name) => (name === fileName ? code : undefined);
      checker = ts.createProgram([fileName], options, host).getTypeChecker();
      for (const [name, specifier] of namespaces) {
        const symbol = checker.getSymbolAtLocation(name);
        if (!symbol) throw Error("UI_NAMESPACE_BINDING_UNRESOLVED");
        namespaceSymbols.set(symbol, specifier);
      }
    }
    function visit(node) {
      if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
        const specifier = namespaceSymbols.get(checker?.getSymbolAtLocation(node.expression));
        if (specifier) add(specifier, node.name.text);
      }
      if (
        ts.isElementAccessExpression(node) &&
        ts.isIdentifier(node.expression) &&
        ts.isStringLiteral(node.argumentExpression)
      ) {
        const specifier = namespaceSymbols.get(checker?.getSymbolAtLocation(node.expression));
        if (specifier) add(specifier, node.argumentExpression.text);
      }
      if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length === 1 &&
        ts.isStringLiteral(node.arguments[0])
      )
        add(node.arguments[0].text, "*");
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  return Object.fromEntries(
    [...bindings]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([specifier, names]) => [specifier, [...names].sort()]),
  );
}
