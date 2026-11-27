import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import ts from "typescript";
import { verifyUiArtifact } from "./ui-release-store.mjs";
import { uiComponentContract, uiComponentAlias } from "./ui-component-contract.mjs";

const sha = (value) => createHash("sha256").update(value).digest("hex");
const namespaceId = "virtual:trixus-ui-host-namespaces";
const namespaceVirtual = "\0" + namespaceId;
const componentPrefix = "\0trixus-ui-component:";

function namespaceExports(specifiers, root) {
  const require = createRequire(import.meta.url);
  const base = ts.readConfigFile(resolve(root, "tsconfig.json"), ts.sys.readFile);
  if (base.error) throw Error("UI_HOST_TYPESCRIPT_CONFIG_REQUIRED");
  const parsed = ts.parseJsonConfigFileContent(base.config, ts.sys, root);
  const sources = new Map(
    specifiers
      .filter((name) => name.startsWith("@/"))
      .map((name) => {
        const resolved = ts.resolveModuleName(
          name,
          resolve(root, "src/router.tsx"),
          parsed.options,
          ts.sys,
        ).resolvedModule;
        if (!resolved) throw Error("UI_HOST_SPECIFIER_UNRESOLVED:" + name);
        return [name, resolved.resolvedFileName];
      }),
  );
  const program = ts.createProgram([...sources.values()], parsed.options);
  const checker = program.getTypeChecker();
  return Object.fromEntries(
    specifiers.map((specifier) => {
      let names;
      if (!sources.has(specifier)) {
        names = Object.keys(require(specifier)).filter((name) => name !== "__esModule");
        if (/^react(?:-dom)?(?:\/.*)?$/.test(specifier) && !names.includes("default"))
          names.push("default");
      } else {
        const file = program.getSourceFile(sources.get(specifier));
        const symbol = file && checker.getSymbolAtLocation(file);
        if (!symbol) throw Error("UI_HOST_NAMESPACE_UNRESOLVED:" + specifier);
        names = checker
          .getExportsOfModule(symbol)
          .filter((item) => {
            const target =
              item.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(item) : item;
            return Boolean(target.flags & ts.SymbolFlags.Value);
          })
          .map((item) => item.name);
      }
      return [specifier, [...new Set(names)].sort()];
    }),
  );
}

/** Namespaces belong to the real Start graph; bridge assets only expose those same objects. */
export function independentUiPlugin({ moduleDirectories = [], hostBundleId } = {}) {
  const root = process.cwd();
  const enabled = moduleDirectories.length > 0;
  if (enabled && !/^[a-f0-9]{64}$/.test(hostBundleId ?? ""))
    throw Error("EXPLICIT_INDEPENDENT_HOST_ID_REQUIRED");
  const modules = moduleDirectories.map((directory) => verifyUiArtifact(directory));
  if (
    enabled &&
    (modules.length !== Object.keys(uiComponentContract).length ||
      new Set(modules.map((item) => item.id)).size !== modules.length)
  )
    throw Error("COMPLETE_INDEPENDENT_UI_COHORT_REQUIRED");
  const contractSha = sha(readFileSync(new URL("./ui-component-contract.mjs", import.meta.url)));
  for (const module of modules) {
    const expected = Object.entries(uiComponentContract[module.id] ?? {}).flatMap(
      ([source, names]) => names.map((name) => uiComponentAlias(module.id, source, name)),
    );
    if (
      !expected.length ||
      module.componentContractSha256 !== contractSha ||
      JSON.stringify([...module.componentExports].sort()) !== JSON.stringify(expected.sort())
    )
      throw Error("UI_COMPONENT_CONTRACT_MISMATCH");
  }
  const specifiers = [...new Set(modules.flatMap((module) => module.sharedImports))].sort();
  if (
    specifiers.some(
      (value) =>
        !/^(?:react(?:-dom)?(?:\/[a-z-]+)?|sonner|@tanstack\/[a-z-]+|@\/[A-Za-z0-9_./-]+)$/.test(
          value,
        ) || value.includes(".."),
    )
  )
    throw Error("UNREVIEWED_UI_HOST_SPECIFIER");
  const ownerPaths = new Map();
  for (const [domain, sources] of Object.entries(uiComponentContract))
    for (const source of Object.keys(sources))
      for (const key of [
        `@/modules/${domain}/${source}`,
        resolve(root, "src/modules", domain, source),
        resolve(root, "src/modules", domain, source + ".tsx"),
      ])
        ownerPaths.set(key.replaceAll("\\", "/"), { domain, source });
  const bridges = Object.fromEntries(
    specifiers.map((specifier) => [
      specifier,
      "trixus-bridges/" + sha(specifier).slice(0, 24) + ".js",
    ]),
  );
  const exportNames = enabled ? namespaceExports(specifiers, root) : {};
  return {
    name: "trixus-independent-ui-app-host",
    enforce: "pre",
    resolveId(id, importer) {
      if (id === namespaceId) return namespaceVirtual;
      if (!enabled) return;
      const candidate =
        id.startsWith(".") && importer && !importer.startsWith("\0")
          ? resolve(dirname(importer.split("?")[0]), id)
          : id;
      const owner = ownerPaths.get(candidate.replaceAll("\\", "/"));
      if (owner) return componentPrefix + owner.domain + "/" + owner.source;
    },
    load(id) {
      if (id === namespaceVirtual) {
        if (!enabled) return "export const uiHostNamespaces = Object.freeze({});";
        return (
          specifiers
            .map((specifier, index) => `import * as n${index} from ${JSON.stringify(specifier)};`)
            .join("\n") +
          "\nexport const uiHostNamespaces=Object.freeze({" +
          specifiers.map((specifier, index) => `${JSON.stringify(specifier)}:n${index}`).join(",") +
          "});"
        );
      }
      if (!enabled) return;
      if (id.startsWith(componentPrefix)) {
        const [domain, source] = id.slice(componentPrefix.length).split("/");
        const names = uiComponentContract[domain]?.[source];
        if (!names) throw Error("UNDECLARED_UI_HOST_COMPONENT_STUB");
        return (
          'import {independentUiComponent} from "@/lib/independent-ui/component";\n' +
          names
            .map(
              (name) =>
                `export const ${name}=independentUiComponent(${JSON.stringify(domain)},${JSON.stringify(uiComponentAlias(domain, source, name))});`,
            )
            .join("\n") +
          (domain === "directory" && source === "contacts"
            ? '\nexport {contactPayload} from "@/lib/contact-payload";'
            : "")
        );
      }
    },
    generateBundle(_options, bundle) {
      if (!enabled) return;
      const included = new Set();
      for (const item of Object.values(bundle))
        if (item.type === "chunk")
          for (const id of Object.keys(item.modules)) included.add(id.replaceAll("\\", "/"));
      const embedded = [...included].filter((id) => ownerPaths.has(id));
      if (embedded.length) throw Error("HOST_EMBEDS_INDEPENDENT_UI_PAGE:" + embedded.join(","));
      if (this.environment.name === "client") {
        for (const [specifier, fileName] of Object.entries(bridges)) {
          const react = /^react(?:-dom)?(?:\/.*)?$/.test(specifier);
          const source =
            `const host=globalThis.__TRIXUS_UI_HOST_NAMESPACES__;if(!host||host.bundleId!==${JSON.stringify(hostBundleId)})throw Error('UI_HOST_RELEASE_MISMATCH');const namespace=host.namespaces[${JSON.stringify(specifier)}];if(!namespace)throw Error('UI_HOST_NAMESPACE_MISSING');\n` +
            exportNames[specifier]
              .map(
                (name, index) =>
                  `const value${index}=${react && name === "default" ? "namespace.default??namespace" : `namespace[${JSON.stringify(name)}]`};export{value${index} as ${JSON.stringify(name)}};`,
              )
              .join("\n");
          this.emitFile({ type: "asset", fileName, source });
        }
        this.emitFile({
          type: "asset",
          fileName: "host-runtime.js",
          source: `const h=globalThis.__TRIXUS_UI_HOST_NAMESPACES__;if(!h||h.bundleId!==${JSON.stringify(hostBundleId)})throw Error('UI_HOST_RELEASE_MISMATCH');export const namespaces=h.namespaces;export const React=namespaces['react'];export const QueryClient=namespaces['@tanstack/react-query'].QueryClient;export const Router=namespaces['@tanstack/react-router'];export const useSession=namespaces['@/lib/session'].useSession;`,
        });
      }
      const metadata = {
        schemaVersion: 1,
        integration: "tanstack-start",
        environment: this.environment.name,
        bundleId: hostBundleId,
        componentContractSha256: contractSha,
        imports: Object.fromEntries(
          Object.entries(bridges).map(([specifier, path]) => [
            specifier,
            `/host/${hostBundleId}/${path}`,
          ]),
        ),
        sharedExportsContract: 1,
        sharedExports: exportNames,
        embeddedOwnerPages: embedded,
        includedSources: [...included]
          .filter((id) => id.startsWith(root + "/src/"))
          .map((id) => id.slice(root.length + 1))
          .sort(),
      };
      const source = JSON.stringify(metadata, null, 2);
      // Nitro copies executable SSR chunks, but does not retain arbitrary SSR assets.
      // Preserve the compiler's graph proof outside its cleaned output directory.
      const graphDirectory = resolve(root, ".task-backups/ui-build-graphs", hostBundleId);
      mkdirSync(graphDirectory, { recursive: true });
      writeFileSync(resolve(graphDirectory, this.environment.name + ".json"), source);
      this.emitFile({
        type: "asset",
        fileName: "trixus-ui-host-build.json",
        source,
      });
    },
  };
}
