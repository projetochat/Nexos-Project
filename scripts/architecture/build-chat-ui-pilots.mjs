import { build } from "vite";
import react from "@vitejs/plugin-react";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const name = process.argv[2];
if (!["chat", "campaigns"].includes(name)) throw Error("Explicit Chat or Campaigns pilot required");
const output = resolve(root, `.task-backups/etapa7-mestre-20261104/visual-app/candidate/${name}`);
if (existsSync(output) && readdirSync(output).length)
  throw Error("Pilot destination must be empty");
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
  "@/lib/session",
  "@/lib/realtime/client",
  "@/lib/realtime/hooks",
  "@/lib/session-context-coordinator",
  "@/lib/trixus-api",
  "@/lib/inbox-tab-state",
  "@/lib/queue-prefs",
  "@/lib/perms",
  "@/routes/contatos",
  "@/modules/tickets/page",
];
await build({
  configFile: false,
  envFile: false,
  publicDir: false,
  root,
  plugins: [
    react(),
    {
      name: "chat-host-domain-api",
      enforce: "pre",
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
      entry: resolve(root, `src/modules/${name}/workspace.ts`),
      formats: ["es"],
      fileName: () => `${name}-workspace.js`,
    },
    rollupOptions: { external: (id) => external.includes(id) },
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
writeFileSync(
  resolve(output, "pilot-manifest.json"),
  JSON.stringify(
    {
      schemaVersion: 1,
      id: name,
      version: "1.0.0",
      hostAbi: 1,
      entry: `${name}-workspace.js`,
      activationApproved: false,
      sharedHostImports: external,
      sources: [...sourceFiles].map(([path, sha256]) => ({ path, sha256 })),
      files,
      limitations: [
        "Local prepared artifact; no current route activation or production publication",
        "Host owns shared session, Router, QueryClient, realtime connection and styles; channels are shared with Campaigns",
        "Browser proof recorded separately; build alone is not acceptance",
      ],
    },
    null,
    2,
  ) + "\n",
);
console.log(
  JSON.stringify({
    result: "CHAT_UI_PILOT_BUILT",
    id: name,
    files: files.length,
    sources: sourceFiles.size,
    activationApproved: false,
  }),
);
