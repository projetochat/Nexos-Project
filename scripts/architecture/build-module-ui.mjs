import { build } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { assertUiPathHasNoLinks } from "./ui-release-store.mjs";
import { uiPeerContracts, uiPeerOwners } from "./ui-peer-contract.mjs";
import { uiComponentContract, uiComponentAlias } from "./ui-component-contract.mjs";
import { collectRequiredHostExports } from "./ui-shared-bindings.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const uiDomains = Object.freeze({
  telemetry: ["workspace.ts", "telemetryManifest", "loadTelemetryWorkspace"],
  chat: ["workspace.ts", "chatManifest", "loadChatWorkspace"],
  campaigns: ["workspace.ts", "campaignsManifest", "loadCampaignsWorkspace"],
  tickets: ["workspace.ts", "ticketsManifest", "loadTicketsWorkspace"],
  subscriptions: ["workspace.ts", "subscriptionsManifest", "loadSubscriptionsWorkspace"],
  directory: ["workspaces.ts", "directoryManifest", "loadDirectoryWorkspace"],
  control: ["workspace.ts", "controlManifest", "loadControlWorkspace"],
});
export async function buildModuleUi({ domain, version, output }) {
  if (!Object.hasOwn(uiDomains, domain) || !/^\d+\.\d+\.\d+$/.test(version ?? ""))
    throw Error("EXPLICIT_UI_DOMAIN_AND_VERSION_REQUIRED");
  const destination = resolve(output);
  if (
    !destination.startsWith(root + "/.task-backups/") &&
    !destination.startsWith(root + "/.release-artifacts/") &&
    !destination.startsWith("/tmp/trixus-ui-")
  )
    throw Error("LOCAL_UI_ARTIFACT_DESTINATION_REQUIRED");
  assertUiPathHasNoLinks(destination);
  for (let parent = dirname(destination); parent !== dirname(parent); parent = dirname(parent))
    if (existsSync(parent) && lstatSync(parent).isSymbolicLink())
      throw Error("UI_ARTIFACT_SYMLINK_PARENT");
  if (existsSync(destination)) throw Error("IMMUTABLE_UI_DESTINATION_ALREADY_EXISTS");
  const staging = destination + ".building-" + randomUUID();
  const [file, manifest, loader] = uiDomains[domain];
  const entry = resolve(root, `src/modules/${domain}/${file}`);
  const source = ts.createSourceFile(
    entry,
    readFileSync(entry, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const declaration = source.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find((item) => item.name.getText(source) === manifest);
  const routeProperty =
    declaration?.initializer && ts.isObjectLiteralExpression(declaration.initializer)
      ? declaration.initializer.properties.find((item) => item.name?.getText(source) === "routes")
      : undefined;
  if (
    !routeProperty ||
    !ts.isPropertyAssignment(routeProperty) ||
    !ts.isArrayLiteralExpression(routeProperty.initializer) ||
    routeProperty.initializer.elements.some((item) => !ts.isStringLiteral(item))
  )
    throw Error("STATIC_REVIEWABLE_UI_ROUTES_REQUIRED");
  const routes = routeProperty.initializer.elements.map((item) => item.text);
  if (
    !routes.length ||
    new Set(routes).size !== routes.length ||
    routes.some((route) => !route.startsWith("/") || route.startsWith("//"))
  )
    throw Error("INVALID_UI_ROUTE_MANIFEST");
  const sources = new Map(),
    imports = new Set();
  const virtual = "\0trixus-ui-release";
  const styles = "\0trixus-ui-release.css";
  const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
  try {
    mkdirSync(staging, { recursive: true });
    await build({
      configFile: false,
      envFile: false,
      publicDir: false,
      root,
      define: {
        "process.env.NODE_ENV": JSON.stringify("production"),
        "import.meta.env.DEV": "false",
        "import.meta.env.PROD": "true",
      },
      plugins: [
        react(),
        tailwindcss(),
        {
          name: "trixus-domain-release",
          enforce: "pre",
          resolveId(source) {
            if (source === "trixus-ui-release.css") return styles;
            if (source === "trixus-ui-release" || source === resolve(root, "trixus-ui-release"))
              return virtual;
          },
          load(id) {
            if (id === styles)
              return `@reference ${JSON.stringify(resolve(root, "src/styles.css"))};\n@import "tailwindcss/utilities" source(none);\n@source ${JSON.stringify(resolve(root, "src/modules", domain))};`;
            if (id !== virtual) return;
            return `import "trixus-ui-release.css";
            import {createElement, useState} from "react";
            import {QueryClient} from "@tanstack/react-query";
            import {useRouter} from "@tanstack/react-router";
            import {useSession} from "@/lib/session";
            export const uiSingletons = Object.freeze({createElement, useState, QueryClient, useRouter, useSession});
            import { ${manifest} as original, ${loader} as load } from ${JSON.stringify(entry)};
            ${Object.entries(uiComponentContract[domain])
              .map(
                ([source, names]) =>
                  `export {${names.map((name) => `${name} as ${uiComponentAlias(domain, source, name)}`).join(",")}} from ${JSON.stringify(resolve(root, "src/modules", domain, source + ".tsx"))};`,
              )
              .join("\n")}
            ${uiPeerContracts
              .filter((contract) => contract.domain === domain)
              .map(
                (contract) =>
                  `export {${contract.exports.join(",")}} from ${JSON.stringify(resolve(root, "src/modules", domain, contract.source))};`,
              )
              .join("\n")}
            export const manifest = Object.freeze({...original, version:${JSON.stringify(version)}});
            export async function loadWorkspace(runtime, signal, route) {
              const result = await load(${domain === "directory" ? "route, runtime, signal" : "runtime, signal, route"});
              return {...result, version:manifest.version};
            }`;
          },
          generateBundle(_options, bundle) {
            for (const item of Object.values(bundle)) {
              if (item.type !== "chunk") continue;
              for (const specifier of [...item.imports, ...item.dynamicImports])
                if (!Object.hasOwn(bundle, specifier) && !specifier.startsWith("."))
                  imports.add(specifier);
            }
            for (const id of this.getModuleIds()) {
              const info = this.getModuleInfo(id);
              if (info?.isExternal) imports.add(id);
              if (id.startsWith(root + "/src/") && !id.includes("?") && existsSync(id))
                sources.set(relative(root, id), sha(readFileSync(id)));
            }
          },
        },
      ],
      resolve: { alias: { "@": resolve(root, "src") } },
      build: {
        outDir: staging,
        emptyOutDir: false,
        sourcemap: false,
        lib: { entry: "trixus-ui-release", formats: ["es"], fileName: () => "workspace.js" },
        rollupOptions: {
          external: (id) =>
            [
              "react",
              "react/jsx-runtime",
              "react/jsx-dev-runtime",
              "react-dom",
              "react-dom/client",
              "sonner",
              "@tanstack/react-query",
              "@tanstack/react-router",
            ].includes(id) ||
            (id.startsWith("@/") && !id.startsWith(`@/modules/${domain}/`)),
        },
      },
    });
    const files = [];
    const visit = (folder) => {
      for (const item of readdirSync(folder, { withFileTypes: true })) {
        const path = resolve(folder, item.name);
        if (item.isSymbolicLink()) throw Error("UI_ARTIFACT_SYMLINK");
        if (item.isDirectory()) visit(path);
        else
          files.push({
            path: relative(staging, path).replaceAll(sep, "/"),
            sha256: sha(readFileSync(path)),
            bytes: lstatSync(path).size,
          });
      }
    };
    visit(staging);
    files.sort((a, b) => a.path.localeCompare(b.path));
    const hostImports = [...imports]
      .filter((specifier) => !Object.hasOwn(uiPeerOwners, specifier))
      .sort();
    const requiredHostExports = collectRequiredHostExports(
      files
        .filter((file) => file.path.endsWith(".js"))
        .map((file) => ({
          path: file.path,
          code: readFileSync(resolve(staging, file.path), "utf8"),
        })),
      hostImports,
    );
    const result = {
      schemaVersion: 1,
      kind: "ui-module",
      id: domain,
      version,
      hostAbi: 1,
      entry: "workspace.js",
      routes,
      componentContractSha256: sha(
        readFileSync(new URL("./ui-component-contract.mjs", import.meta.url)),
      ),
      componentExports: Object.entries(uiComponentContract[domain]).flatMap(([source, names]) =>
        names.map((name) => uiComponentAlias(domain, source, name)),
      ),
      stylesheets: files.filter((file) => file.path.endsWith(".css")).map((file) => file.path),
      activationApproved: false,
      sharedImports: hostImports,
      requiredHostExportsContract: 1,
      requiredHostExports,
      moduleImports: Object.fromEntries(
        [...imports]
          .filter((specifier) => Object.hasOwn(uiPeerOwners, specifier))
          .sort()
          .map((specifier) => [specifier, uiPeerOwners[specifier]]),
      ),
      sources: [...sources].sort().map(([path, sha256]) => ({ path, sha256 })),
      lockSha256: sha(readFileSync(resolve(root, "bun.lock"))),
      files,
      builderSha256: sha(readFileSync(fileURLToPath(import.meta.url))),
      peerContractSha256: sha(readFileSync(new URL("./ui-peer-contract.mjs", import.meta.url))),
      boundaries: {
        react: "host-singleton",
        router: "host-singleton",
        queryClient: "host-singleton",
        session: "host-singleton",
        styles: "host-theme",
        ssr: "host-pinned-release-required",
      },
    };
    const artifactId = sha(JSON.stringify(result));
    writeFileSync(
      resolve(staging, "ui-manifest.json"),
      JSON.stringify({ ...result, artifactId }, null, 2) + "\n",
    );
    // Never replace an existing release, including one created during this build.
    if (existsSync(destination)) throw Error("IMMUTABLE_UI_DESTINATION_ALREADY_EXISTS");
    renameSync(staging, destination);
    return {
      id: domain,
      version,
      artifactId,
      files: files.length,
      sources: sources.size,
      sharedImports: imports.size,
      activationApproved: false,
    };
  } catch (error) {
    rmSync(staging, { recursive: true, force: true });
    throw error;
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 5)
    throw Error("Usage: build-module-ui.mjs <domain> <version> <new-local-directory>");
  process.stdout.write(
    JSON.stringify(
      await buildModuleUi({
        domain: process.argv[2],
        version: process.argv[3],
        output: process.argv[4],
      }),
    ) + "\n",
  );
}
