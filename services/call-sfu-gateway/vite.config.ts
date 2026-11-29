import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
export default defineConfig({
  define: { "import.meta.env.VITE_TRIXUS_API_URL": JSON.stringify("/api") },
  root: fileURLToPath(new URL("./guest", import.meta.url)),
  plugins: [tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("../../src", import.meta.url)) } },
  build: {
    outDir: fileURLToPath(
      new URL("../../.task-temp/native-calls-20261129/group/guest-assets", import.meta.url),
    ),
    emptyOutDir: false,
  },
  server: { fs: { allow: [fileURLToPath(new URL("../..", import.meta.url))] } },
});
