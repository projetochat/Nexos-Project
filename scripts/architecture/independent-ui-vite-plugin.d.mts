import type { Plugin } from "vite";
export function independentUiPlugin(options?: {
  moduleDirectories?: string[];
  hostBundleId?: string;
}): Plugin;
