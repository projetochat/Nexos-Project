import { build } from "vite";
import react from "@vitejs/plugin-react";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const output = resolve(root, ".task-backups/etapa5-mestre-20261104/visual-app/candidate");
if (existsSync(output) && readdirSync(output).length)
  throw new Error("Pilot destination must be empty.");
mkdirSync(output, { recursive: true });
const sourceFiles = new Map();
const external = [
  "react",
  "react/jsx-runtime",
  "react/jsx-dev-runtime",
  "react-dom",
  "sonner",
  "@tanstack/react-query",
  "@tanstack/react-router",
  "@/components/app-shell",
  "@/hooks/use-tenant-entitlements",
  "@/lib/unified-session-runtime",
  "@/lib/trixus-api",
  "@/modules/subscriptions/api",
];
await build({
  configFile: false,
  envFile: false,
  publicDir: false,
  root,
  plugins: [
    react(),
    {
      name: "subscriptions-host-domain-api",
      enforce: "pre",
      resolveId(id, importer) {
        if (id === "./api" && importer?.endsWith("/src/modules/subscriptions/page.tsx"))
          return { id: "@/modules/subscriptions/api", external: true };
      },
      generateBundle() {
        for (const id of this.getModuleIds())
          if (id.startsWith(root + "/src/") && !id.includes("?") && existsSync(id))
            sourceFiles.set(
              relative(root, id),
              createHash("sha256").update(readFileSync(id)).digest("hex"),
            );
      },
    },
  ],
  resolve: { alias: { "@": resolve(root, "src") } },
  build: {
    outDir: output,
    emptyOutDir: false,
    lib: {
      entry: resolve(root, "src/modules/subscriptions/workspace.ts"),
      formats: ["es"],
      fileName: () => "subscriptions-workspace.js",
    },
    rollupOptions: {
      external: (id) =>
        external.includes(id) || id === resolve(root, "src/modules/subscriptions/api.ts"),
      output: {
        paths: (id) =>
          id === resolve(root, "src/modules/subscriptions/api.ts")
            ? "@/modules/subscriptions/api"
            : id,
      },
    },
  },
});
const files = readdirSync(output)
  .filter((file) => file.endsWith(".js"))
  .map((path) => ({
    path,
    sha256: createHash("sha256")
      .update(readFileSync(resolve(output, path)))
      .digest("hex"),
  }));
const manifest = {
  schemaVersion: 1,
  id: "subscriptions",
  version: "1.0.0",
  hostAbi: 1,
  entry: "subscriptions-workspace.js",
  activationApproved: false,
  sharedHostImports: external,
  sources: [...sourceFiles].map(([path, sha256]) => ({ path, sha256 })),
  files,
  limitations: [
    "Prepared local publication pilot, no current startup/routing change",
    "Host owns singleton dependencies, session, shell, entitlements, HTTP adapters and global styles",
    "A Vite host resolves shared imports in this local browser proof; production host import policy and publication remain gated",
  ],
};
writeFileSync(resolve(output, "pilot-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
process.stdout.write(
  JSON.stringify({
    result: "SUBSCRIPTIONS_UI_PILOT_BUILT",
    files: files.length,
    sourceFiles: sourceFiles.size,
    activationApproved: false,
  }) + "\n",
);
