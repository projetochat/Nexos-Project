import { build } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { createHash, randomUUID } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { assertUiPathHasNoLinks, verifyUiArtifact } from "./ui-release-store.mjs";
import { publicRuntimeKeys } from "./public-runtime-contract.mjs";
import { uiPeerOwners } from "./ui-peer-contract.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const sha = (value) => createHash("sha256").update(value).digest("hex");
export async function buildUiHost(output, moduleDirectories, { ssr = false } = {}) {
  const destination = resolve(output);
  assertUiPathHasNoLinks(destination);
  if (
    !destination.startsWith(root + "/.task-backups/") &&
    !destination.startsWith(root + "/.release-artifacts/")
  )
    throw Error("PREPARED_LOCAL_HOST_DESTINATION_REQUIRED");
  if (existsSync(destination)) throw Error("IMMUTABLE_HOST_DESTINATION_EXISTS");
  const modules = moduleDirectories.map((directory) => verifyUiArtifact(directory));
  if (!modules.length || new Set(modules.map((item) => item.id)).size !== modules.length)
    throw Error("UNIQUE_REVIEWED_UI_MODULES_REQUIRED");
  const lockSha256 = sha(readFileSync(resolve(root, "bun.lock")));
  if (modules.some((item) => item.lockSha256 !== lockSha256))
    throw Error("HOST_MODULE_DEPENDENCIES_DIFFER");
  const specifiers = [...new Set(modules.flatMap((item) => item.sharedImports))].sort();
  if (
    specifiers.some(
      (item) =>
        !/^(?:react(?:-dom)?(?:\/[a-z-]+)?|sonner|@tanstack\/[a-z-]+|@\/[A-Za-z0-9_./-]+)$/.test(
          item,
        ) || item.includes(".."),
    )
  )
    throw Error("UNREVIEWED_HOST_IMPORT");
  const sources = [];
  const visitSource = (folder) => {
    for (const item of readdirSync(folder, { withFileTypes: true })) {
      const path = resolve(folder, item.name);
      if (item.isSymbolicLink()) throw Error("HOST_SOURCE_SYMLINK");
      if (item.isDirectory()) visitSource(path);
      else if (
        /\.(?:tsx?|css|json|png|svg|ico)$/.test(item.name) &&
        !/\.(?:test|spec)\./.test(item.name)
      )
        sources.push({ path: relative(root, path), sha256: sha(readFileSync(path)) });
    }
  };
  visitSource(resolve(root, "src"));
  visitSource(resolve(root, "public"));
  sources.sort((a, b) => a.path.localeCompare(b.path));
  const peerContractSha256 = sha(readFileSync(new URL("./ui-peer-contract.mjs", import.meta.url)));
  const bundleId = sha(
    JSON.stringify({
      sources,
      lockSha256,
      specifiers,
      builder: sha(readFileSync(fileURLToPath(import.meta.url))),
      peerContractSha256,
      publicRuntimeContractSha256: sha(
        readFileSync(new URL("./public-runtime-contract.mjs", import.meta.url)),
      ),
    }),
  );
  const require = createRequire(import.meta.url);
  const cjsFacades = Object.fromEntries(
    specifiers
      .filter((value) => /^react(?:-dom)?(?:\/.*)?$/.test(value))
      .map((specifier) => {
        const names = Object.keys(require(specifier)).filter(
          (name) => name !== "default" && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name),
        );
        return [
          specifier,
          `import source from ${JSON.stringify(specifier)}; export const {${names.join(",")}}=source; export default source;`,
        ];
      }),
  );
  const entries = Object.fromEntries(
    specifiers.map((specifier) => ["bridge-" + sha(specifier).slice(0, 16), specifier]),
  );
  entries["host-runtime"] = null;
  const virtualPaths = Object.fromEntries(
    Object.keys(entries).map((name) => [resolve(root, "trixus-host-" + name), name]),
  );
  const staging = destination + ".building-" + randomUUID();
  mkdirSync(staging, { recursive: true });
  try {
    await build({
      root,
      configFile: false,
      envFile: false,
      publicDir: false,
      define: {
        "process.env.NODE_ENV": JSON.stringify("production"),
        ...Object.fromEntries(
          publicRuntimeKeys.map((key) => ["import.meta.env." + key, "undefined"]),
        ),
        __TRIXUS_UI_BUNDLE_ID__: JSON.stringify(bundleId),
      },
      resolve: {
        alias: { "@": resolve(root, "src") },
        dedupe: ["react", "react-dom", "@tanstack/react-query", "@tanstack/react-router"],
      },
      plugins: [
        react(),
        tailwindcss(),
        {
          name: "trixus-host-facades",
          enforce: "pre",
          resolveId(id) {
            if (Object.hasOwn(virtualPaths, id)) return "\0" + virtualPaths[id];
          },
          load(id) {
            if (id === resolve(root, "src/styles.css"))
              return readFileSync(id, "utf8").replaceAll(
                'url("/inbox-background-',
                'url("../public/inbox-background-',
              );
            if (!id.startsWith("\0") || !Object.hasOwn(entries, id.slice(1))) return;
            const specifier = entries[id.slice(1)];
            if (specifier && cjsFacades[specifier]) return cjsFacades[specifier];
            if (specifier)
              return `export * from ${JSON.stringify(specifier)};${specifier === "react" || specifier.startsWith("react-dom") ? `export {default} from ${JSON.stringify(specifier)};` : ""}`;
            return `import "@/styles.css";
            export * as React from "react";
            export {createRoot, hydrateRoot} from "react-dom/client";
            export {QueryClient, QueryClientProvider, dehydrate, hydrate} from "@tanstack/react-query";
            export {ThemeProvider} from "@/components/theme-provider";
            export {AppShell} from "@/components/app-shell";
            export {AdminShell} from "@/components/admin-shell";
            export * as Router from "@tanstack/react-router";
            export {useSession, canAccessSessionRoute} from "@/lib/session";
            export * as api from "@/lib/trixus-api";
            export {createModuleHostPilot} from "@/lib/architecture-pilots/module-host";
            export {createPinnedUiHost} from "@/lib/pinned-ui-host";
            export {moduleSessionQueryKey} from "@/lib/unified-session-runtime";`;
          },
        },
      ],
      build: {
        outDir: staging,
        ssr,
        rollupOptions: {
          external: (id) =>
            Object.hasOwn(uiPeerOwners, id) ||
            (ssr &&
              /^(?:react(?:-dom)?(?:\/.*)?|@tanstack\/react-(?:query|router)|sonner)$/.test(id)),
        },
        emptyOutDir: false,
        sourcemap: false,
        lib: {
          entry: Object.fromEntries(
            Object.entries(virtualPaths).map(([path, name]) => [name, path]),
          ),
          formats: ["es"],
          fileName: (_format, name) => name + ".js",
        },
      },
    });
    cpSync(resolve(root, "public"), resolve(staging, "public"), { recursive: true });
    const files = [];
    const visitOutput = (folder) => {
      for (const item of readdirSync(folder, { withFileTypes: true })) {
        const path = resolve(folder, item.name);
        if (item.isSymbolicLink()) throw Error("HOST_ASSET_SYMLINK");
        if (item.isDirectory()) visitOutput(path);
        else
          files.push({
            path: relative(staging, path),
            sha256: sha(readFileSync(path)),
            bytes: readFileSync(path).byteLength,
          });
      }
    };
    visitOutput(staging);
    files.sort((a, b) => a.path.localeCompare(b.path));
    const imports = Object.fromEntries(
      specifiers.map((specifier) => [specifier, "bridge-" + sha(specifier).slice(0, 16) + ".js"]),
    );
    const content = {
      schemaVersion: 1,
      kind: ssr ? "ui-host-server" : "ui-host",
      id: "shell",
      version: "1.0.0",
      hostAbi: 1,
      activationApproved: false,
      bundleId,
      entry: "host-runtime.js",
      routes: ["/"],
      sharedImports: [],
      moduleImports: uiPeerOwners,
      lockSha256,
      imports,
      peerContractSha256,
      sources,
      files,
    };
    const manifest = { ...content, artifactId: sha(JSON.stringify(content)) };
    writeFileSync(resolve(staging, "ui-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
    if (existsSync(destination)) throw Error("IMMUTABLE_HOST_DESTINATION_EXISTS");
    renameSync(staging, destination);
    return {
      bundleId,
      artifactId: manifest.artifactId,
      files: files.length,
      imports: specifiers.length,
      activationApproved: false,
    };
  } catch (error) {
    rmSync(staging, { recursive: true, force: true });
    throw error;
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length < 4)
    throw Error("Usage: build-ui-host.mjs <new-local-output> <module-directories...>");
  process.stdout.write(
    JSON.stringify(
      await buildUiHost(
        process.argv[2],
        process.argv.slice(3).filter((value) => value !== "--ssr"),
        { ssr: process.argv.includes("--ssr") },
      ),
    ) + "\n",
  );
}
