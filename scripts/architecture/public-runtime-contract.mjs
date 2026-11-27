export const publicRuntimeKeys = Object.freeze([
  "VITE_TRIXUS_API_URL",
  "VITE_TRIXUS_PLATFORM_APP_URL",
  "VITE_TRIXUS_TENANT_APP_URL",
  "VITE_APP_MODE",
  "VITE_SUPABASE_URL",
  "VITE_SUPABASE_PUBLISHABLE_KEY",
  "VITE_SUPABASE_PROJECT_ID",
  "VITE_TRIXUS_UNIFIED_ADMIN_ENABLED",
  "VITE_TRIXUS_REALTIME_ENABLED",
  "VITE_TRIXUS_CONTROL_UI_ENABLED",
]);
export function validatePublicRuntime(input) {
  if (
    !input ||
    input.schemaVersion !== 1 ||
    !/^[a-f0-9]{64}$/.test(input.configId ?? "") ||
    !/^[a-f0-9]{64}$/.test(input.bundleId ?? "") ||
    Object.keys(input).sort().join() !==
      ["schemaVersion", "configId", "bundleId", "values"].sort().join() ||
    !input.values ||
    typeof input.values !== "object" ||
    Array.isArray(input.values)
  )
    throw new Error("INVALID_PUBLIC_RUNTIME_CONFIG");
  if (Object.keys(input.values).sort().join() !== [...publicRuntimeKeys].sort().join())
    throw new Error("PUBLIC_CONFIG_KEYS_MUST_MATCH_ALLOWLIST");
  const values = {};
  for (const key of publicRuntimeKeys) {
    const value = input.values[key];
    if (typeof value !== "string" || value.length > 4096 || /[\u0000-\u001f]/.test(value))
      throw new Error("INVALID_PUBLIC_CONFIG_VALUE");
    if (key.endsWith("_URL") && value) {
      const url = new URL(value);
      if (
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
      )
        throw new Error("INVALID_PUBLIC_CONFIG_URL");
      if (!key.endsWith("API_URL") && url.pathname !== "/")
        throw new Error("PUBLIC_ORIGIN_REQUIRED");
    }
    if (key.endsWith("_ENABLED") && value !== "" && !["true", "false"].includes(value))
      throw new Error("INVALID_PUBLIC_CONFIG_FLAG");
    if (
      key === "VITE_APP_MODE" &&
      !["production", "homologation", "development", "test"].includes(value)
    )
      throw new Error("INVALID_PUBLIC_APP_MODE");
    if (key === "VITE_SUPABASE_PUBLISHABLE_KEY" && value && !value.startsWith("sb_publishable_")) {
      try {
        const claims = JSON.parse(
          atob(value.split(".")[1].replaceAll("-", "+").replaceAll("_", "/")),
        );
        if (claims.role !== "anon") throw Error();
      } catch {
        throw new Error("ONLY_SUPABASE_PUBLIC_ANON_KEY_ALLOWED");
      }
    }
    values[key] = value;
  }
  return Object.freeze({
    schemaVersion: 1,
    configId: input.configId,
    bundleId: input.bundleId,
    values: Object.freeze(values),
  });
}
export function serializePublicRuntime(input) {
  return JSON.stringify(validatePublicRuntime(input))
    .replaceAll("<", "\\u003c")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}
