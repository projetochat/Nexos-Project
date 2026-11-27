import test from "node:test";
import assert from "node:assert/strict";
import {
  publicRuntimeKeys,
  serializePublicRuntime,
  validatePublicRuntime,
} from "./public-runtime-contract.mjs";

const config = () => ({
  schemaVersion: 1,
  bundleId: "a".repeat(64),
  configId: "b".repeat(64),
  values: Object.fromEntries(
    publicRuntimeKeys.map((key) => [key, key === "VITE_APP_MODE" ? "test" : ""]),
  ),
});
test("strict public allowlist rejects injected private keys, credentials and dangerous origins", () => {
  for (const mutate of [
    (p) => {
      p.values.DATABASE_URL = "not-a-public-setting";
    },
    (p) => {
      p.values.VITE_TRIXUS_API_URL = "https://user:password@example.test/api";
    },
    (p) => {
      p.values.VITE_TRIXUS_TENANT_APP_URL = "javascript:alert(1)";
    },
    (p) => {
      p.values.VITE_SUPABASE_PUBLISHABLE_KEY = "sb_secret_do-not-publish";
    },
    (p) => {
      p.values.VITE_TRIXUS_REALTIME_ENABLED = "enabled";
    },
    (p) => {
      p.values.VITE_TRIXUS_PLATFORM_APP_URL = "https://example.test/path";
    },
    (p) => {
      p.values.VITE_TRIXUS_API_URL = "https://example.test/api?token=test";
    },
    (p) => {
      delete p.values.VITE_APP_MODE;
    },
    (p) => {
      p.private = "forbidden";
    },
  ]) {
    const input = config();
    mutate(input);
    assert.throws(() => validatePublicRuntime(input));
  }
});
test("only public anon JWT or publishable key is accepted", () => {
  const input = config();
  input.values.VITE_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_synthetic";
  assert.ok(validatePublicRuntime(input));
  const jwt = (role) =>
    "e30." + Buffer.from(JSON.stringify({ role })).toString("base64url") + ".signature";
  input.values.VITE_SUPABASE_PUBLISHABLE_KEY = jwt("anon");
  assert.ok(validatePublicRuntime(input));
  input.values.VITE_SUPABASE_PUBLISHABLE_KEY = jwt("service_role");
  assert.throws(() => validatePublicRuntime(input));
});
test("serialization cannot close inert JSON element or inject executable markup", () => {
  const input = config();
  input.values.VITE_SUPABASE_PROJECT_ID = "</script><script>alert(1)</script>";
  const serialized = serializePublicRuntime(input);
  assert.equal(serialized.includes("<"), false);
  assert.equal(
    JSON.parse(serialized).values.VITE_SUPABASE_PROJECT_ID,
    input.values.VITE_SUPABASE_PROJECT_ID,
  );
  assert.equal(Object.isFrozen(validatePublicRuntime(input).values), true);
});
