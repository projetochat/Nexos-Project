import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import {
  serializePublicRuntime,
  validatePublicRuntime,
  type PublicRuntimeConfig,
} from "../../scripts/architecture/public-runtime-contract.mjs";
import { expectedUiBundleId } from "./ui-bundle-identity";

/** Opt-in server process configuration. The current deployment keeps its existing build configuration. */
export function loadPublicRuntimeFile(
  path: string | undefined,
  expectedBundleId = expectedUiBundleId(),
): PublicRuntimeConfig | undefined {
  if (!path) return undefined;
  if (statSync(path).size > 65536) throw Error("PUBLIC_CONFIG_FILE_TOO_LARGE");
  const config = validatePublicRuntime(JSON.parse(readFileSync(path, "utf8")));
  if (!expectedBundleId || config.bundleId !== expectedBundleId)
    throw Error("PUBLIC_CONFIG_BUNDLE_MISMATCH");
  const fingerprint = createHash("sha256").update(JSON.stringify(config.values)).digest("hex");
  if (config.configId !== fingerprint) throw Error("PUBLIC_CONFIG_CHECKSUM_MISMATCH");
  return config;
}
export async function pinPublicRuntimeResponse(
  response: Response,
  config: PublicRuntimeConfig | undefined,
) {
  if (!config || !(response.headers.get("content-type") ?? "").includes("text/html"))
    return response;
  const html = await response.text();
  if (!/<head(?:\s[^>]*)?>/i.test(html)) throw Error("PUBLIC_CONFIG_HTML_HEAD_REQUIRED");
  const pinned = html.replace(
    /<head(?:\s[^>]*)?>/i,
    (head) =>
      `${head}<script type="application/json" id="trixus-public-runtime">${serializePublicRuntime(config)}</script>`,
  );
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.delete("etag");
  // HTML and its config are one release snapshot; immutable JS/CSS retain their own cache policy.
  headers.set("cache-control", "private, no-store");
  headers.set("x-trixus-bundle-id", config.bundleId);
  headers.set("x-trixus-config-id", config.configId);
  return new Response(pinned, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
