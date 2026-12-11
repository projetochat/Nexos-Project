import { assertOwnedBusinessWrites } from "../../scripts/architecture/service-write-boundaries.mjs";
import { assertCrossDomainImports } from "../../scripts/architecture/cross-domain-imports.mjs";
import { assertServiceDataBoundary } from "../../scripts/architecture/service-data-boundary.mjs";
import { assertServiceCodeBoundary } from "../../scripts/architecture/service-boundaries.mjs";
import { createHash, randomUUID } from "node:crypto";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { assertGeneratedSchema } from "./service-schema.mjs";

const backend = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(backend, "..");
export const serviceManifest = JSON.parse(
  readFileSync(resolve(backend, "services.manifest.json"), "utf8"),
);
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const filesBelow = (folder) =>
  readdirSync(folder, { withFileTypes: true }).flatMap((item) => {
    const path = resolve(folder, item.name);
    if (item.isSymbolicLink()) throw new Error("Symbolic link inside prepared service artifact.");
    return item.isDirectory() ? filesBelow(path) : [path];
  });
export function buildService(name) {
  if (
    serviceManifest.schemaVersion !== 1 ||
    !Object.hasOwn(serviceManifest.services, name) ||
    !/^[a-z][a-z0-9-]{1,40}$/.test(name)
  )
    throw new Error("Unknown explicit service.");
  assertServiceDataBoundary(name);
  const descriptor = serviceManifest.services[name];
  const finalDestination = resolve(backend, "dist-services", name);
  const destination = resolve(backend, "dist-services", ".building-" + name + "-" + randomUUID());
  const artifactRoot = resolve(backend, "dist-services");
  if (
    !finalDestination.startsWith(artifactRoot + sep) ||
    (existsSync(artifactRoot) && lstatSync(artifactRoot).isSymbolicLink())
  )
    throw new Error("Unsafe artifact destination.");
  const finalMarker = resolve(finalDestination, ".trixus-service-artifact.json");
  const marker = resolve(destination, ".trixus-service-artifact.json");
  if (existsSync(finalDestination)) {
    if (
      lstatSync(finalDestination).isSymbolicLink() ||
      !existsSync(finalMarker) ||
      JSON.parse(readFileSync(finalMarker, "utf8")).service !== name
    )
      throw new Error("Refusing to replace an unrelated directory.");
  }
  const prismaSource = resolve(backend, "src/generated/prisma");
  if (!existsSync(resolve(prismaSource, "schema.prisma")))
    throw new Error("Generate the reviewed Prisma client before building.");
  const sourceSchema = readFileSync(resolve(backend, "prisma/schema.prisma"), "utf8"),
    generatedSchema = readFileSync(resolve(prismaSource, "schema.prisma"), "utf8");
  const schemaTokenSha256 = assertGeneratedSchema(sourceSchema, generatedSchema);
  const configPath = resolve(backend, "tsconfig.build.json");
  const base = ts.readConfigFile(configPath, ts.sys.readFile);
  if (base.error) throw new Error(ts.flattenDiagnosticMessageText(base.error.messageText, "\n"));
  const parsed = ts.parseJsonConfigFileContent(
    base.config,
    ts.sys,
    backend,
    {
      rootDir: resolve(backend, "src"),
      outDir: destination,
      incremental: false,
      noEmit: false,
    },
    configPath,
  );
  if (parsed.errors.length)
    throw new Error(ts.formatDiagnosticsWithColorAndContext(parsed.errors, diagnosticHost));
  const entry = resolve(backend, descriptor.entry);
  if (!entry.startsWith(resolve(backend, "src") + sep))
    throw new Error("Service entry outside source root.");
  const scriptDeclaration = resolve(backend, "src/processing/bullmq-script.d.ts");
  if (
    sha(readFileSync(scriptDeclaration)) !==
    "fd8217b032ee73a627fadc27a9460a577d040f25dcab28b373c24854b4116326"
  )
    throw new Error("UNREVIEWED_BULL_SCRIPT_DECLARATION");
  const program = ts.createProgram([entry, scriptDeclaration], parsed.options);
  const sourceFiles = program
    .getSourceFiles()
    .filter((file) => !file.isDeclarationFile && !program.isSourceFileFromExternalLibrary(file));
  if (
    sourceFiles.some(
      (file) =>
        resolve(file.fileName) === resolve(backend, "src/app.module.ts") ||
        resolve(file.fileName) === resolve(backend, "src/main.ts"),
    )
  )
    throw new Error("Independent service includes main application composition.");
  assertOwnedBusinessWrites(sourceFiles, ts, undefined, undefined, program.getTypeChecker());
  assertCrossDomainImports(sourceFiles, ts);
  assertServiceCodeBoundary(
    name,
    sourceFiles.map((file) => file.fileName),
  );
  const checker = program.getTypeChecker();
  const decoratorName = (expression) => {
    let symbol = checker.getSymbolAtLocation(expression);
    if (symbol?.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    return symbol?.getName() ?? expression.getText();
  };
  const runtimeClassNames = new Set();
  const gatewayClasses = [];
  const controllerClasses = sourceFiles
    .flatMap((file) => {
      const names = [];
      const visit = (node) => {
        if (ts.isClassDeclaration(node) && node.name) {
          runtimeClassNames.add(node.name.text);
          if (
            ts.canHaveDecorators(node) &&
            ts
              .getDecorators(node)
              ?.some(
                (decorator) =>
                  ts.isCallExpression(decorator.expression) &&
                  decoratorName(decorator.expression.expression) === "WebSocketGateway",
              )
          )
            gatewayClasses.push(node.name.text);
        }
        if (
          ts.isClassDeclaration(node) &&
          node.name &&
          ts.canHaveDecorators(node) &&
          ts
            .getDecorators(node)
            ?.some(
              (decorator) =>
                ts.isCallExpression(decorator.expression) &&
                decoratorName(decorator.expression.expression) === "Controller",
            )
        )
          names.push(node.name.text);
        ts.forEachChild(node, visit);
      };
      visit(file);
      return names;
    })
    .sort();
  if (controllerClasses.some((name) => !descriptor.controllers?.includes(name)))
    throw new Error(
      "Independent runtime includes an undeclared controller class: " +
        controllerClasses.filter((name) => !descriptor.controllers?.includes(name)).join(", "),
    );
  if (
    !descriptor.processorLanes?.length &&
    (serviceManifest.runtimePolicy?.apiForbiddenClasses ?? []).some((name) =>
      runtimeClassNames.has(name),
    )
  )
    throw new Error("Independent HTTP API carries a forbidden consumer implementation.");
  if (name !== "realtime" && gatewayClasses.length)
    throw new Error("Only the reviewed realtime transport may carry websocket gateways.");
  const diagnostics = ts.getPreEmitDiagnostics(program);
  if (diagnostics.length)
    throw new Error(ts.formatDiagnosticsWithColorAndContext(diagnostics, diagnosticHost));
  mkdirSync(destination, { recursive: true });
  try {
    writeFileSync(marker, JSON.stringify({ schemaVersion: 1, service: name }) + "\n");
    const emitted = program.emit();
    if (emitted.emitSkipped || emitted.diagnostics.length)
      throw new Error("Independent emit failed.");
    cpSync(
      resolve(backend, "scripts/service-runtime-launcher.mjs"),
      resolve(destination, "runtime-launcher.mjs"),
    );
    cpSync(prismaSource, resolve(destination, "generated/prisma"), {
      recursive: true,
      filter: (path) => !/[/\\]\.env(?:\.|$)/.test(path),
    });
    const lockPath = ["bun.lock", "bun.lockb", "package-lock.json", "pnpm-lock.yaml"]
      .map((file) => resolve(root, file))
      .find(existsSync);
    if (!lockPath) throw new Error("Verified workspace dependency lock is required.");
    const dependencyProvenance = {
      rootPackageSha256: sha(readFileSync(resolve(root, "package.json"))),
      backendPackageSha256: sha(readFileSync(resolve(backend, "package.json"))),
      lockFile: relative(root, lockPath),
      lockSha256: sha(readFileSync(lockPath)),
    };
    const provenancePath = resolve(destination, "dependency-provenance");
    mkdirSync(provenancePath);
    cpSync(resolve(root, "package.json"), resolve(provenancePath, "root.package.json"));
    cpSync(resolve(backend, "package.json"), resolve(provenancePath, "backend.package.json"));
    cpSync(lockPath, resolve(provenancePath, dependencyProvenance.lockFile));
    const dependencies = JSON.parse(
      readFileSync(resolve(backend, "package.json"), "utf8"),
    ).dependencies;
    const compiledEntry = descriptor.entry.replace(/^src\//, "").replace(/\.ts$/, ".js");
    writeFileSync(
      resolve(destination, "package.json"),
      JSON.stringify(
        {
          name: "@trixus/" + name,
          private: true,
          type: "commonjs",
          scripts: { start: "node runtime-launcher.mjs" },
          dependencies,
        },
        null,
        2,
      ) + "\n",
    );
    const source = sourceFiles
      .map((file) => ({
        path: relative(root, file.fileName).replaceAll(sep, "/"),
        sha256: sha(readFileSync(file.fileName)),
      }))
      .sort((a, b) => a.path.localeCompare(b.path));
    const migrations = filesBelow(resolve(backend, "prisma/migrations"))
      .map((file) => ({
        path: relative(resolve(backend, "prisma/migrations"), file).replaceAll(sep, "/"),
        sha256: sha(readFileSync(file)),
      }))
      .sort((a, b) => a.path.localeCompare(b.path));
    const checksums = filesBelow(destination)
      .map((file) => ({
        path: relative(destination, file).replaceAll(sep, "/"),
        sha256: sha(readFileSync(file)),
      }))
      .sort((a, b) => a.path.localeCompare(b.path));
    const result = {
      schemaVersion: 1,
      service: name,
      activationApproved: false,
      entry: compiledEntry,
      descriptor,
      controllerClasses,
      gatewayClasses: gatewayClasses.sort(),
      runtimeClassNames: [...runtimeClassNames].sort(),
      dependencyProvenance,
      source,
      sourceFingerprint: sha(JSON.stringify(source)),
      compilerSupport: [
        {
          path: "backend/src/processing/bullmq-script.d.ts",
          sha256: sha(readFileSync(scriptDeclaration)),
        },
      ],
      schemaSha256: sha(readFileSync(resolve(backend, "prisma/schema.prisma"))),
      generatedSchemaSha256: sha(generatedSchema),
      schemaTokenSha256,
      selfExcluded: ["artifact-manifest.json"],
      migrationSetFingerprint: sha(JSON.stringify(migrations)),
      migrations,
      checksums,
      limitations: [
        "External node dependencies must be installed from the verified workspace lock; no runtime migration/seed.",
        "Prepared artifact is not an approved release or proof of current production version.",
        "No traffic transfer, credential activation or consumer handover is performed by this builder.",
      ],
    };
    writeFileSync(
      resolve(destination, "artifact-manifest.json"),
      JSON.stringify(result, null, 2) + "\n",
    );
    const previous = resolve(artifactRoot, ".previous-" + name + "-" + randomUUID());
    let movedPrevious = false;
    if (existsSync(finalDestination)) {
      renameSync(finalDestination, previous);
      movedPrevious = true;
    }
    try {
      renameSync(destination, finalDestination);
    } catch (error) {
      if (movedPrevious) renameSync(previous, finalDestination);
      throw error;
    }
    if (movedPrevious) rmSync(previous, { recursive: true });
    return {
      service: name,
      entry: compiledEntry,
      sourceFiles: source.length,
      checksumFiles: checksums.length,
      artifactManifest: relative(
        root,
        resolve(finalDestination, "artifact-manifest.json"),
      ).replaceAll(sep, "/"),
      databaseConnection: false,
    };
  } catch (error) {
    if (existsSync(destination)) rmSync(destination, { recursive: true });
    throw error;
  }
}
const diagnosticHost = {
  getCanonicalFileName: (file) => file,
  getCurrentDirectory: () => backend,
  getNewLine: () => "\n",
};
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) throw new Error("Usage: node scripts/build-service.mjs <service>");
  process.stdout.write(JSON.stringify(buildService(process.argv[2])) + "\n");
}
