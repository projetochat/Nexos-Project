import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { frontendTestInventory } from "./scripts/frontend-test-inventory.mjs";

const root = fileURLToPath(new URL(".", import.meta.url));
/** Unit/component tests use their router mocks; production transforms remain in vite.config.ts. */
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { include: frontendTestInventory(root).vitest },
});
