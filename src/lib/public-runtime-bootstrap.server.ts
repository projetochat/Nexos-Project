import { loadPublicRuntimeFile } from "./public-runtime-config.server";
// Imported before error-page/favicon and before the dynamic router graph.
export const publicRuntimeConfig = loadPublicRuntimeFile(process.env.TRIXUS_PUBLIC_CONFIG_FILE);
if (publicRuntimeConfig) globalThis.__TRIXUS_PUBLIC_RUNTIME__ = publicRuntimeConfig;
