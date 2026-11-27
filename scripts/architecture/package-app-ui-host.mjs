import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { assertUiPathHasNoLinks, verifyUiArtifact } from "./ui-release-store.mjs";
import { uiPeerOwners } from "./ui-peer-contract.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
function filesBelow(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isSymbolicLink()) throw Error("UI_APP_ARTIFACT_SYMLINK");
    const path = resolve(folder, entry.name);
    return entry.isDirectory() ? filesBelow(path) : [path];
  });
}

/** Packages the actual Start/Nitro client and executable server, not a replacement demonstration shell. */
export function packageAppUiHost({ buildDirectory, output }) {
  const build = resolve(buildDirectory),
    destination = resolve(output);
  if (
    !destination.startsWith(root + "/.task-backups/") &&
    !destination.startsWith(root + "/.release-artifacts/")
  )
    throw Error("LOCAL_UI_APP_ARTIFACT_DESTINATION_REQUIRED");
  assertUiPathHasNoLinks(build);
  assertUiPathHasNoLinks(destination);
  if (existsSync(destination)) throw Error("IMMUTABLE_UI_APP_DESTINATION_EXISTS");
  const client = resolve(build, "public"),
    server = resolve(build, "server");
  const clientMetadata = JSON.parse(readFileSync(resolve(client, "trixus-ui-host-build.json")));
  const graphPath = resolve(
    root,
    ".task-backups/ui-build-graphs",
    clientMetadata.bundleId,
    "ssr.json",
  );
  assertUiPathHasNoLinks(graphPath);
  const serverMetadata = JSON.parse(readFileSync(graphPath));
  const receipt = JSON.parse(readFileSync(resolve(build, "ui-build-receipt.json")));
  const actualFiles = [...filesBelow(client), ...filesBelow(server)]
    .map((path) => ({
      path: relative(build, path).replaceAll("\\", "/"),
      sha256: sha(readFileSync(path)),
    }))
    .sort((a, b) => a.path.localeCompare(b.path));
  if (
    receipt.schemaVersion !== 1 ||
    receipt.bundleId !== clientMetadata.bundleId ||
    receipt.graphs?.client !== sha(readFileSync(resolve(client, "trixus-ui-host-build.json"))) ||
    receipt.graphs?.ssr !== sha(readFileSync(graphPath)) ||
    JSON.stringify(receipt.files) !== JSON.stringify(actualFiles)
  )
    throw Error("UI_EXECUTABLE_BUILD_RECEIPT_MISMATCH");
  if (
    !/^[a-f0-9]{64}$/.test(clientMetadata.bundleId) ||
    clientMetadata.bundleId !== serverMetadata.bundleId ||
    clientMetadata.environment !== "client" ||
    serverMetadata.environment !== "ssr" ||
    clientMetadata.integration !== "tanstack-start" ||
    clientMetadata.componentContractSha256 !== serverMetadata.componentContractSha256 ||
    clientMetadata.sharedExportsContract !== 1 ||
    serverMetadata.sharedExportsContract !== 1 ||
    JSON.stringify(clientMetadata.sharedExports) !== JSON.stringify(serverMetadata.sharedExports) ||
    !clientMetadata.includedSources.includes("src/lib/independent-ui/host-registry.ts") ||
    !serverMetadata.includedSources.includes("src/lib/independent-ui/bootstrap.server.ts") ||
    clientMetadata.embeddedOwnerPages.length ||
    serverMetadata.embeddedOwnerPages.length ||
    JSON.stringify(clientMetadata.imports) !== JSON.stringify(serverMetadata.imports)
  )
    throw Error("REAL_UI_APP_GRAPH_PAIR_REQUIRED");
  const bundleId = clientMetadata.bundleId;
  const imports = Object.fromEntries(
    Object.entries(clientMetadata.imports).map(([specifier, path]) => {
      const prefix = `/host/${bundleId}/`;
      if (!path.startsWith(prefix)) throw Error("UI_APP_BRIDGE_IDENTITY_MISMATCH");
      return [specifier, path.slice(prefix.length)];
    }),
  );
  const manifests = {};
  for (const kind of ["ui-host", "ui-host-server"]) {
    const target = resolve(destination, kind === "ui-host" ? "client" : "server");
    mkdirSync(target, { recursive: true });
    if (kind === "ui-host") cpSync(client, target, { recursive: true });
    else {
      cpSync(server, resolve(target, "server"), { recursive: true });
      // Nitro's generated static middleware reads ../public relative to server/.
      cpSync(client, resolve(target, "public"), { recursive: true });
      cpSync(resolve(client, "trixus-bridges"), resolve(target, "trixus-bridges"), {
        recursive: true,
      });
      writeFileSync(
        resolve(target, "package.json"),
        JSON.stringify({ type: "module", private: true }),
      );
    }
    writeFileSync(
      resolve(target, "entry.js"),
      kind === "ui-host"
        ? 'export * from "./host-runtime.js";\n'
        : 'import "./server/index.mjs";\n',
    );
    const files = filesBelow(target)
      .map((path) => ({
        path: relative(target, path).replaceAll("\\", "/"),
        sha256: sha(readFileSync(path)),
        bytes: readFileSync(path).length,
      }))
      .sort((a, b) => a.path.localeCompare(b.path));
    const content = {
      schemaVersion: 1,
      kind,
      id: "shell",
      version: "1.0.0",
      hostAbi: 1,
      activationApproved: false,
      integration: "tanstack-start",
      sharedExportsContract: 1,
      sharedExports: clientMetadata.sharedExports,
      bundleId,
      entry: "entry.js",
      routes: ["/"],
      sharedImports: [],
      imports,
      moduleImports: uiPeerOwners,
      lockSha256: sha(readFileSync(resolve(root, "bun.lock"))),
      peerContractSha256: sha(readFileSync(new URL("./ui-peer-contract.mjs", import.meta.url))),
      componentContractSha256: clientMetadata.componentContractSha256,
      realApplicationGraph: kind === "ui-host" ? clientMetadata : serverMetadata,
      files,
    };
    const manifest = { ...content, artifactId: sha(JSON.stringify(content)) };
    writeFileSync(resolve(target, "ui-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
    verifyUiArtifact(target, kind);
    manifests[kind] = {
      directory: target,
      artifactId: manifest.artifactId,
      bundleId,
      files: files.length,
    };
  }
  return {
    schemaVersion: 1,
    integration: "tanstack-start",
    bundleId,
    manifests,
    embeddedOwnerPages: 0,
    activationApproved: false,
  };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 4)
    throw Error("Usage: package-app-ui-host.mjs <Nitro-output> <new-local-artifact-directory>");
  process.stdout.write(
    JSON.stringify(packageAppUiHost({ buildDirectory: process.argv[2], output: process.argv[3] })) +
      "\n",
  );
}
