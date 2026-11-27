import { afterEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  publicRuntimeKeys,
  validatePublicRuntime,
} from "../../scripts/architecture/public-runtime-contract.mjs";
import { loadPublicRuntimeFile, pinPublicRuntimeResponse } from "./public-runtime-config.server";
import { publicAssetUrl, publicSetting } from "./public-runtime-config";

const roots: string[] = [];
afterEach(() => {
  delete globalThis.__TRIXUS_PUBLIC_RUNTIME__;
  roots.splice(0).forEach((root) => rmSync(root, { recursive: true }));
});
function config(origin: string) {
  const values = Object.fromEntries(
    publicRuntimeKeys.map((key) => [key, key === "VITE_APP_MODE" ? "test" : ""]),
  );
  values.VITE_TRIXUS_API_URL = `${origin}/api`;
  return validatePublicRuntime({
    schemaVersion: 1,
    bundleId: "a".repeat(64),
    configId: createHash("sha256").update(JSON.stringify(values)).digest("hex"),
    values,
  });
}
describe("one immutable bundle with pinned public configuration", () => {
  it("keeps legacy asset URLs and pins prepared assets to the same host release", () => {
    expect(publicAssetUrl("/trixus-logo.png")).toBe("/trixus-logo.png");
    globalThis.__TRIXUS_PUBLIC_RUNTIME__ = config("https://hml.example.test");
    expect(publicAssetUrl("/trixus-logo.png")).toBe(
      `/host/${"a".repeat(64)}/public/trixus-logo.png`,
    );
    expect(() => publicAssetUrl("//foreign.test/image.png")).toThrow();
    expect(() => publicAssetUrl("/../secret.png")).toThrow();
  });
  it("uses two configurations with the same bundle without leaking environment between snapshots", async () => {
    for (const origin of ["https://hml.example.test", "https://production.example.test"]) {
      const input = config(origin);
      const root = mkdtempSync(join(tmpdir(), "trixus-public-test-"));
      roots.push(root);
      const path = join(root, "public.json");
      writeFileSync(path, JSON.stringify(input));
      const loaded = loadPublicRuntimeFile(path, "a".repeat(64))!;
      globalThis.__TRIXUS_PUBLIC_RUNTIME__ = loaded;
      expect(publicSetting("VITE_TRIXUS_API_URL", "legacy")).toBe(origin + "/api");
      const response = await pinPublicRuntimeResponse(
        new Response(
          "<!doctype html><html><head><script src='/assets/immutable.js'></script></head><body>Trixus</body></html>",
          {
            headers: {
              "content-type": "text/html",
              etag: "old",
              "content-length": "10",
              "content-security-policy": "script-src 'self'",
            },
          },
        ),
        loaded,
      );
      const html = await response.text();
      expect(html.indexOf("trixus-public-runtime")).toBeLessThan(
        html.indexOf("/assets/immutable.js"),
      );
      expect(response.headers.get("x-trixus-bundle-id")).toBe("a".repeat(64));
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.headers.get("content-security-policy")).toBe("script-src 'self'");
      expect(response.headers.has("etag")).toBe(false);
      expect(response.headers.has("content-length")).toBe(false);
    }
  });
  it("rejects checksum drift and preserves the legacy response when not activated", async () => {
    const input = config("https://hml.example.test");
    const root = mkdtempSync(join(tmpdir(), "trixus-public-test-"));
    roots.push(root);
    const path = join(root, "public.json");
    writeFileSync(path, JSON.stringify({ ...input, configId: "b".repeat(64) }));
    expect(() => loadPublicRuntimeFile(path, "a".repeat(64))).toThrow(
      "PUBLIC_CONFIG_CHECKSUM_MISMATCH",
    );
    expect(loadPublicRuntimeFile(undefined)).toBeUndefined();
    expect(() => loadPublicRuntimeFile(path)).toThrow("PUBLIC_CONFIG_BUNDLE_MISMATCH");
    expect(() => loadPublicRuntimeFile(path, "c".repeat(64))).toThrow(
      "PUBLIC_CONFIG_BUNDLE_MISMATCH",
    );
    const response = new Response("existing");
    expect(await pinPublicRuntimeResponse(response, undefined)).toBe(response);
    expect(publicSetting("VITE_TRIXUS_API_URL", "legacy")).toBe("legacy");
  });
});
