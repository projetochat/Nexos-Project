import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
const sha = (value) => createHash("sha256").update(value).digest("hex");

/** Copies the installed production dependency graph from the reviewed Bun lock, offline. */
export function selectRuntimeDependencies(root, output) {
  root = realpathSync(root);
  output = resolve(output);
  if (existsSync(output)) throw Error("NEW_RUNTIME_DEPENDENCY_DESTINATION_REQUIRED");
  for (let parent = dirname(output); parent !== dirname(parent); parent = dirname(parent))
    if (existsSync(parent) && lstatSync(parent).isSymbolicLink())
      throw Error("RUNTIME_DESTINATION_SYMLINK");
  const lockBytes = readFileSync(resolve(root, "bun.lock"));
  const parsed = ts.parseConfigFileTextToJson("bun.lock", lockBytes.toString());
  if (parsed.error || parsed.config?.lockfileVersion !== 1)
    throw Error("REVIEWED_BUN_LOCK_REQUIRED");
  const locked = new Set(
    Object.values(parsed.config.packages ?? {})
      .filter(Array.isArray)
      .map((entry) => entry[0]),
  );
  const backendPackage = JSON.parse(readFileSync(resolve(root, "backend/package.json"), "utf8"));
  const bunRoot = realpathSync(resolve(root, "node_modules/.bun"));
  if (
    output.startsWith(bunRoot + sep) ||
    output.startsWith(resolve(root, "backend/node_modules") + sep)
  )
    throw Error("RUNTIME_OUTPUT_INSIDE_DEPENDENCIES");
  const omittedEnvironmentFiles = new Set();
  const installerRoot = resolve(
    bunRoot,
    "@ffmpeg-installer+ffmpeg@1.1.0/node_modules/@ffmpeg-installer/ffmpeg",
  );
  const queue = [],
    seen = new Set(),
    packageVersions = new Map();
  const collect = (path) => {
    const actual = realpathSync(path);
    if (!actual.startsWith(bunRoot + sep)) throw Error("DEPENDENCY_ESCAPES_LOCKED_BUN_STORE");
    const bucket = relative(bunRoot, actual).split(sep)[0];
    if (!bucket || bucket === "..") throw Error("INVALID_RUNTIME_DEPENDENCY_BUCKET");
    if (!seen.has(bucket)) {
      seen.add(bucket);
      queue.push(bucket);
    }
  };
  const direct = Object.keys(backendPackage.dependencies ?? {}).sort();
  if (!direct.length) throw Error("EXPLICIT_PRODUCTION_DEPENDENCIES_REQUIRED");
  const links = [];
  for (const name of direct) {
    if (!/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/.test(name)) throw Error("INVALID_DEPENDENCY_NAME");
    const path = resolve(root, "backend/node_modules", name);
    if (!lstatSync(path).isSymbolicLink()) throw Error("REVIEWED_BUN_SYMLINK_LAYOUT_REQUIRED");
    collect(path);
    links.push({ path: "backend/node_modules/" + name, target: readlinkSync(path) });
  }
  const inspect = (folder) => {
    for (const item of readdirSync(folder, { withFileTypes: true })) {
      const path = resolve(folder, item.name);
      if (item.name === ".env" || item.name.startsWith(".env.")) {
        // Reviewed 1.1.0 entry uses os/path/fs/package.json and never reads this file.
        if (
          path === resolve(installerRoot, ".env") &&
          sha(readFileSync(resolve(installerRoot, "index.js"))) ===
            "6555847225007ccce718178ba4e3fe34c7a84f9736a7bb379127a781b2cd869a"
        ) {
          omittedEnvironmentFiles.add(relative(root, path));
          continue;
        }
        throw Error("ENVIRONMENT_FILE_IN_RUNTIME_DEPENDENCY:" + relative(root, path));
      }
      if (item.isSymbolicLink()) collect(path);
      else if (item.isDirectory()) inspect(path);
      else if (!item.isFile()) throw Error("NON_REGULAR_RUNTIME_DEPENDENCY");
      else if (item.name === "package.json") {
        const metadata = JSON.parse(readFileSync(path, "utf8"));
        // Embedded package fixtures have no name/version; only installed package roots are validated.
        const parent = dirname(path),
          parts = relative(bunRoot, parent).split(sep);
        if (
          parts[1] === "node_modules" &&
          (parts.length === 3 || (parts.length === 4 && parts[2].startsWith("@"))) &&
          metadata.name &&
          metadata.version
        ) {
          const key = metadata.name + "@" + metadata.version;
          if (!locked.has(key)) throw Error("INSTALLED_RUNTIME_VERSION_NOT_IN_LOCK:" + key);
          packageVersions.set(relative(root, parent), key);
        }
      }
    }
  };
  // Inspect before writing; no partial runtime is promoted after an unsafe graph.
  for (let index = 0; index < queue.length; index++) inspect(resolve(bunRoot, queue[index]));
  mkdirSync(output, { recursive: true });
  try {
    for (const bucket of queue)
      cpSync(resolve(bunRoot, bucket), resolve(output, "node_modules/.bun", bucket), {
        recursive: true,
        dereference: false,
        verbatimSymlinks: true,
        errorOnExist: true,
        filter: (path) => !omittedEnvironmentFiles.has(relative(root, path)),
      });
    for (const link of links) {
      const path = resolve(output, link.path);
      mkdirSync(dirname(path), { recursive: true });
      symlinkSync(link.target, path);
    }
    const files = [];
    const walk = (folder) => {
      for (const item of readdirSync(folder, { withFileTypes: true })) {
        const path = resolve(folder, item.name),
          name = relative(output, path);
        if (item.isDirectory()) walk(path);
        else if (item.isSymbolicLink()) {
          const actual = realpathSync(path);
          if (!actual.startsWith(output + sep)) throw Error("COPIED_RUNTIME_LINK_ESCAPES_ARTIFACT");
          files.push({ path: name, link: readlinkSync(path) });
        } else
          files.push({ path: name, sha256: sha(readFileSync(path)), bytes: lstatSync(path).size });
      }
    };
    walk(output);
    files.sort((a, b) => a.path.localeCompare(b.path));
    const content = {
      schemaVersion: 1,
      activationApproved: false,
      directDependencies: direct,
      rootPackageSha256: sha(readFileSync(resolve(root, "package.json"))),
      backendPackageSha256: sha(readFileSync(resolve(root, "backend/package.json"))),
      lockSha256: sha(lockBytes),
      installedVersions: [...packageVersions].sort().map(([path, version]) => ({ path, version })),
      files,
      omittedEnvironmentFiles: [...omittedEnvironmentFiles].sort(),
      limitations: [
        "Reuses installed files after exact locked version checks; file hashes recorded, no new registry tarball integrity attestation",
        "No network, install, migration or environment configuration is copied",
      ],
    };
    const manifest = { ...content, artifactId: sha(JSON.stringify(content)) };
    writeFileSync(
      resolve(output, "runtime-dependencies-manifest.json"),
      JSON.stringify(manifest, null, 2) + "\n",
    );
    return {
      artifactId: manifest.artifactId,
      directDependencies: direct.length,
      installedPackages: packageVersions.size,
      files: files.length,
      activationApproved: false,
    };
  } catch (error) {
    rmSync(output, { recursive: true, force: true });
    throw error;
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 4)
    throw Error("Usage: select-runtime-dependencies.mjs <reviewed-workspace> <new-local-output>");
  process.stdout.write(
    JSON.stringify(selectRuntimeDependencies(process.argv[2], process.argv[3])) + "\n",
  );
}
