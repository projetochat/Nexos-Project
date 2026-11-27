import { createPublicKey } from "node:crypto";

export type TokenConfiguration = { get<T = string>(name: string): T | undefined };
export const PUBLIC_RING = "TRIXUS_JWT_PUBLIC_KEY_RING";
export const REFRESH_RING = "TRIXUS_REFRESH_KEY_RING";
export const validKid = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);

export function normalizePublicKey(value: unknown) {
  try {
    if (typeof value !== "string" || !/^-----BEGIN (RSA )?PUBLIC KEY-----/.test(value))
      throw new Error();
    const key = createPublicKey(value);
    if (key.asymmetricKeyType !== "rsa" || (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048)
      throw new Error();
    return key.export({ type: "spki", format: "pem" }).toString();
  } catch {
    throw new Error("Invalid Identity public key.");
  }
}

/** Bounded, local configuration only. Never accepts a key location from a token. */
export function tokenKeyring(
  config: TokenConfiguration,
  slot: typeof PUBLIC_RING | typeof REFRESH_RING,
) {
  const raw = config.get<string>(slot);
  if (raw === undefined) return null;
  try {
    if (typeof raw !== "string" || raw.length > 65536) throw new Error();
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    const ring = parsed as { version?: unknown; keys?: unknown };
    if (
      ring.version !== 1 ||
      Object.keys(ring).sort().join(",") !== "keys,version" ||
      !Array.isArray(ring.keys) ||
      ring.keys.length < 1 ||
      ring.keys.length > 8
    )
      throw new Error();
    const field = slot === PUBLIC_RING ? "publicKey" : "secret";
    const keys = new Map<string, string>();
    for (const entry of ring.keys) {
      if (
        !entry ||
        typeof entry !== "object" ||
        Array.isArray(entry) ||
        Object.keys(entry).sort().join(",") !== [field, "kid"].sort().join(",")
      )
        throw new Error();
      const item = entry as Record<string, unknown>;
      if (!validKid(item.kid) || keys.has(item.kid)) throw new Error();
      const material = slot === PUBLIC_RING ? normalizePublicKey(item[field]) : item[field];
      if (
        typeof material !== "string" ||
        material.length < 32 ||
        material.startsWith("change-me") ||
        keysHasValue(keys, material)
      )
        throw new Error();
      keys.set(item.kid, material);
    }
    return keys;
  } catch {
    throw new Error("Invalid Identity token key ring.");
  }
}
function keysHasValue(keys: Map<string, string>, value: string) {
  return [...keys.values()].includes(value);
}

export function activeKey(config: TokenConfiguration, ring: Map<string, string>, name: string) {
  const kid = config.get<string>(name);
  if (!validKid(kid) || !ring.has(kid)) throw new Error("Invalid active Identity key identifier.");
  return { kid, key: ring.get(kid)! };
}
export function deadline(config: TokenConfiguration, name: string) {
  const value = config.get<string>(name);
  if (
    !value ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value) ||
    !Number.isFinite(Date.parse(value))
  )
    throw new Error("Invalid Identity compatibility deadline.");
  const parsed = new Date(value);
  if (parsed.toISOString() !== (value.includes(".") ? value : value.replace("Z", ".000Z")))
    throw new Error("Invalid Identity compatibility deadline.");
  return parsed.getTime();
}
export function header(token: string) {
  try {
    const part = token.split(".")[0];
    if (!part || part.length > 8192 || !/^[a-zA-Z0-9_-]+$/.test(part)) throw new Error();
    const result: unknown = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
    if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error();
    const h = result as Record<string, unknown>;
    if (["jku", "x5u", "jwk", "crit"].some((name) => Object.hasOwn(h, name))) throw new Error();
    if (Object.hasOwn(h, "kid") && !validKid(h.kid)) throw new Error();
    return h;
  } catch {
    throw new Error("Invalid Identity token header.");
  }
}
