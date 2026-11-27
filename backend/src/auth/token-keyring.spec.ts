import { generateKeyPairSync } from "node:crypto";
import { JwtService } from "@nestjs/jwt";
import { describe, it, expect, vi } from "vitest";
import { TokenCodec } from "./token-codec";
import type { JwtPayload } from "./auth.types";

const jwt = new JwtService();
function pair() {
  const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return {
    publicKey: keys.publicKey.export({ type: "spki", format: "pem" }).toString(),
    privateKey: keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };
}
const a = pair(),
  b = pair();
const ring = (keys: Array<{ kid: string; publicKey?: string; secret?: string }>) =>
  JSON.stringify({ version: 1, keys });
const payload: JwtPayload = {
  sub: "synthetic",
  tenantId: "tenant",
  membershipId: "member",
  roleId: "role",
  roleKey: "agent",
  platformRole: "USER",
  surface: "tenant",
  aud: "trixus-tenant",
  typ: "access",
};
const refresh = "synthetic-refresh-legacy-minimum-32-characters";
const access = "synthetic-access-legacy-minimum-32-characters";
const publicRing = ring([
  { kid: "a", publicKey: a.publicKey },
  { kid: "b", publicKey: b.publicKey },
]);
const issuer = {
  TRIXUS_JWT_ASYMMETRIC_ENABLED: "true",
  TRIXUS_AUTH_TOKEN_ROLE: "issuer",
  TRIXUS_JWT_PUBLIC_KEY_RING: publicRing,
  TRIXUS_JWT_ACTIVE_KID: "a",
  TRIXUS_JWT_PRIVATE_KEY: a.privateKey,
  JWT_REFRESH_SECRET: refresh,
};
const consumer = {
  TRIXUS_JWT_ASYMMETRIC_ENABLED: "true",
  TRIXUS_AUTH_TOKEN_ROLE: "verifier",
  TRIXUS_JWT_PUBLIC_KEY_RING: publicRing,
};
function codec(config: Record<string, string | undefined>) {
  return new TokenCodec(jwt, { get: <T>(key: string) => config[key] as T | undefined });
}
const date = (offset: number) => new Date(Date.now() + offset).toISOString();
const decodeHeader = (token: string) =>
  JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString());

describe("opt-in Identity key rotation", () => {
  it("rejects orphan rotation settings and impossible calendar dates at startup", () => {
    const old = {
      TRIXUS_JWT_ASYMMETRIC_ENABLED: "true",
      TRIXUS_AUTH_TOKEN_ROLE: "issuer",
      TRIXUS_JWT_PUBLIC_KEY: a.publicKey,
      TRIXUS_JWT_PRIVATE_KEY: a.privateKey,
      JWT_REFRESH_SECRET: refresh,
    };
    for (const orphan of [
      { TRIXUS_JWT_ACTIVE_KID: "a" },
      { TRIXUS_JWT_LEGACY_RS_ACCEPT_UNTIL: date(1000) },
      { TRIXUS_REFRESH_ACTIVE_KID: "r1" },
      { TRIXUS_REFRESH_LEGACY_ACCEPT_UNTIL: date(1000) },
    ])
      expect(() => codec({ ...old, ...orphan }).validate("issuer", true)).toThrow();
    expect(() =>
      codec({
        ...consumer,
        TRIXUS_JWT_PUBLIC_KEY: a.publicKey,
        TRIXUS_JWT_LEGACY_RS_ACCEPT_UNTIL: "2026-02-31T00:00:00Z",
      }).validate("verifier", true),
    ).toThrow(/deadline/);
    expect(() =>
      codec({
        JWT_SECRET: access,
        JWT_REFRESH_SECRET: refresh,
        TRIXUS_JWT_PUBLIC_KEY_RING: publicRing,
      }).validate("issuer", true),
    ).toThrow(/asymmetric/);
  });
  it("rejects weak/shared HS compatibility secrets and a remote future cutoff", () => {
    const now = Math.floor(Date.now() / 1000) * 1000;
    const settings = {
      ...issuer,
      JWT_SECRET: "weak",
      TRIXUS_JWT_LEGACY_HS_ISSUED_BEFORE: new Date(now).toISOString(),
      TRIXUS_JWT_LEGACY_HS_ACCEPT_UNTIL: new Date(now + 900000).toISOString(),
    };
    expect(() => codec(settings).validate("issuer", true)).toThrow(/legacy access secret/);
    expect(() => codec({ ...settings, JWT_SECRET: refresh }).validate("issuer", true)).toThrow(
      /legacy access secret/,
    );
    expect(() =>
      codec({
        ...settings,
        JWT_SECRET: access,
        TRIXUS_JWT_LEGACY_HS_ISSUED_BEFORE: new Date(now + 86400000).toISOString(),
        TRIXUS_JWT_LEGACY_HS_ACCEPT_UNTIL: new Date(now + 86400000 + 900000).toISOString(),
      }).validate("issuer", true),
    ).toThrow(/window/);
  });
  it.each(["access", "password_setup", "tenant_selection"] as const)(
    "supports overlap, active switch, withdrawal and compatible return for %s",
    async (typ) => {
      const old = await codec(issuer).sign({ ...payload, typ }, "JWT_SECRET", "10m");
      const rotated = {
        ...issuer,
        TRIXUS_JWT_ACTIVE_KID: "b",
        TRIXUS_JWT_PRIVATE_KEY: b.privateKey,
      };
      const next = await codec(rotated).sign({ ...payload, typ }, "JWT_SECRET", "10m");
      expect(decodeHeader(old).kid).toBe("a");
      expect(decodeHeader(next).kid).toBe("b");
      for (const token of [old, next])
        expect(await codec(consumer).verify(token, "JWT_SECRET")).toMatchObject({
          ...payload,
          typ,
        });
      const onlyB = codec({
        ...consumer,
        TRIXUS_JWT_PUBLIC_KEY_RING: ring([{ kid: "b", publicKey: b.publicKey }]),
      });
      await expect(onlyB.verify(old, "JWT_SECRET")).rejects.toThrow(/Unknown/);
      expect(await onlyB.verify(next, "JWT_SECRET")).toMatchObject({ typ });
      expect(await codec(issuer).verify(next, "JWT_SECRET")).toMatchObject({ typ });
    },
  );
  it("preserves expiration and rejects no expiration despite a trusted kid", async () => {
    const expired = await codec(issuer).sign(payload, "JWT_SECRET", -1);
    await expect(codec(consumer).verify(expired, "JWT_SECRET")).rejects.toMatchObject({
      name: "TokenExpiredError",
    });
    const unbounded = await jwt.signAsync(payload, {
      privateKey: a.privateKey,
      keyid: "a",
      algorithm: "RS256",
      issuer: "trixus-identity",
    });
    await expect(codec(consumer).verify(unbounded, "JWT_SECRET")).rejects.toThrow(/expiration/);
  });
  it("accepts pre-kid RS only within an explicitly dated legacy window", async () => {
    const token = await jwt.signAsync(payload, {
      privateKey: a.privateKey,
      algorithm: "RS256",
      issuer: "trixus-identity",
      expiresIn: "15m",
    });
    await expect(codec(consumer).verify(token, "JWT_SECRET")).rejects.toThrow();
    const compatible = {
      ...consumer,
      TRIXUS_JWT_PUBLIC_KEY: a.publicKey,
      TRIXUS_JWT_LEGACY_RS_ACCEPT_UNTIL: date(60_000),
    };
    expect(await codec(compatible).verify(token, "JWT_SECRET")).toMatchObject(payload);
    await expect(
      codec({ ...compatible, TRIXUS_JWT_LEGACY_RS_ACCEPT_UNTIL: date(-1) }).verify(
        token,
        "JWT_SECRET",
      ),
    ).rejects.toThrow(/closed/);
  });
  it("accepts legacy HS only on the issuer, before the bounded cutoff; no fallback", async () => {
    const now = Math.floor(Date.now() / 1000) * 1000;
    const legacy = await codec({ JWT_SECRET: access, JWT_REFRESH_SECRET: refresh }).sign(
      payload,
      "JWT_SECRET",
      "15m",
    );
    const compatible = {
      ...issuer,
      JWT_SECRET: access,
      TRIXUS_JWT_LEGACY_HS_ISSUED_BEFORE: new Date(now).toISOString(),
      TRIXUS_JWT_LEGACY_HS_ACCEPT_UNTIL: new Date(now + 900_000).toISOString(),
    };
    codec(compatible).validate("issuer", true);
    expect(await codec(compatible).verify(legacy, "JWT_SECRET")).toMatchObject(payload);
    await expect(codec(consumer).verify(legacy, "JWT_SECRET")).rejects.toThrow(/restricted/);
    await expect(
      codec({
        ...compatible,
        TRIXUS_JWT_LEGACY_HS_ACCEPT_UNTIL: new Date(now + 900_001).toISOString(),
      }).verify(legacy, "JWT_SECRET"),
    ).rejects.toThrow(/window/);
    vi.useFakeTimers();
    try {
      vi.setSystemTime(now + 900_001);
      await expect(codec(compatible).verify(legacy, "JWT_SECRET")).rejects.toThrow(/closed/);
    } finally {
      vi.useRealTimers();
    }
  });
  it("rejects legacy HS minted after cutoff or with lifetime exceeding the access window", async () => {
    const now = Math.floor(Date.now() / 1000);
    const compatible = {
      ...issuer,
      JWT_SECRET: access,
      TRIXUS_JWT_LEGACY_HS_ISSUED_BEFORE: new Date(now * 1000).toISOString(),
      TRIXUS_JWT_LEGACY_HS_ACCEPT_UNTIL: new Date((now + 900) * 1000).toISOString(),
    };
    for (const claims of [
      { iat: now + 1, exp: now + 600 },
      { iat: now - 100, exp: now + 850 },
    ]) {
      const token = await jwt.signAsync(
        { ...payload, ...claims },
        { secret: access, algorithm: "HS256" },
      );
      await expect(codec(compatible).verify(token, "JWT_SECRET")).rejects.toThrow(/lifetime/);
    }
  });
  it("rotates issuer-only refresh keys without substituting access keys or requiring a new refresh response", async () => {
    const first = "synthetic-refresh-first-minimum-32-characters",
      second = "synthetic-refresh-second-minimum-32-characters";
    const settings = {
      ...issuer,
      TRIXUS_REFRESH_KEY_RING: ring([
        { kid: "r1", secret: first },
        { kid: "r2", secret: second },
      ]),
      TRIXUS_REFRESH_ACTIVE_KID: "r1",
      TRIXUS_REFRESH_LEGACY_ACCEPT_UNTIL: date(7 * 86400000),
    };
    const old = await codec({ JWT_SECRET: access, JWT_REFRESH_SECRET: refresh }).sign(
      { ...payload, typ: "refresh" },
      "JWT_REFRESH_SECRET",
      "7d",
    );
    const current = await codec(settings).sign(
      { ...payload, typ: "refresh" },
      "JWT_REFRESH_SECRET",
      "7d",
    );
    const rotated = { ...settings, TRIXUS_REFRESH_ACTIVE_KID: "r2" };
    const next = await codec(rotated).sign(
      { ...payload, typ: "refresh" },
      "JWT_REFRESH_SECRET",
      "7d",
    );
    codec(rotated).validate("issuer", true);
    expect(decodeHeader(current).kid).toBe("r1");
    expect(decodeHeader(next).kid).toBe("r2");
    for (const token of [old, current, next])
      expect(await codec(rotated).verify(token, "JWT_REFRESH_SECRET")).toMatchObject({
        typ: "refresh",
      });
    await expect(codec(rotated).verify(current, "JWT_SECRET")).rejects.toThrow();
    const accessToken = await codec(rotated).sign(payload, "JWT_SECRET", "15m");
    await expect(codec(rotated).verify(accessToken, "JWT_REFRESH_SECRET")).rejects.toThrow();
    const onlyNew = {
      ...rotated,
      TRIXUS_REFRESH_KEY_RING: ring([{ kid: "r2", secret: second }]),
      TRIXUS_REFRESH_LEGACY_ACCEPT_UNTIL: date(-1),
    };
    await expect(codec(onlyNew).verify(current, "JWT_REFRESH_SECRET")).rejects.toThrow(/Unknown/);
    await expect(codec(onlyNew).verify(old, "JWT_REFRESH_SECRET")).rejects.toThrow(/closed/);
    expect(await codec(onlyNew).verify(next, "JWT_REFRESH_SECRET")).toMatchObject({
      typ: "refresh",
    });
  });
  it.each([
    "JWT_SECRET",
    "JWT_REFRESH_SECRET",
    "TRIXUS_JWT_PRIVATE_KEY",
    "TRIXUS_REFRESH_KEY_RING",
    "TRIXUS_REFRESH_ACTIVE_KID",
    "TRIXUS_REFRESH_LEGACY_ACCEPT_UNTIL",
    "TRIXUS_JWT_LEGACY_HS_ACCEPT_UNTIL",
  ])("refuses issuer setting %s on public consumers", (key) => {
    expect(() =>
      codec({ ...consumer, [key]: "forbidden-material" }).validate("verifier", true),
    ).toThrow(/must not receive/);
  });
  it("rejects unknown, malformed and remote key headers without trying other keys", async () => {
    for (const h of [
      { kid: "unknown" },
      { kid: "../a" },
      { kid: "a", jku: "https://invalid.example/keys" },
      { kid: "a", jwk: {} },
      { kid: "a", crit: ["custom"] },
    ]) {
      const token = await jwt.signAsync(payload, {
        privateKey: a.privateKey,
        algorithm: "RS256",
        issuer: "trixus-identity",
        expiresIn: "10m",
        header: { alg: "RS256", ...h },
      });
      await expect(codec(consumer).verify(token, "JWT_SECRET")).rejects.toThrow();
    }
    const forged = await jwt.signAsync(payload, {
      secret: Buffer.from(a.publicKey),
      algorithm: "HS256",
      keyid: "a",
      expiresIn: "10m",
    });
    await expect(codec(consumer).verify(forged, "JWT_SECRET")).rejects.toThrow();
  });
  it("rejects duplicate IDs/material, unbounded rings, wrong pair and invalid deadlines without leaking keys", () => {
    for (const value of [
      "not-json",
      ring([]),
      ring([
        { kid: "a", publicKey: a.publicKey },
        { kid: "a", publicKey: b.publicKey },
      ]),
      ring([
        { kid: "a", publicKey: a.publicKey },
        { kid: "other", publicKey: a.publicKey },
      ]),
      ring(Array.from({ length: 9 }, (_, i) => ({ kid: "key" + i, publicKey: a.publicKey }))),
      ring([{ kid: "a", publicKey: a.privateKey }]),
    ]) {
      expect(() =>
        codec({ ...consumer, TRIXUS_JWT_PUBLIC_KEY_RING: value }).validate("verifier", true),
      ).toThrow("Invalid Identity token key ring.");
    }
    expect(() =>
      codec({ ...issuer, TRIXUS_JWT_PRIVATE_KEY: b.privateKey }).validate("issuer", true),
    ).toThrow(/pair/);
    expect(() =>
      codec({ ...issuer, TRIXUS_JWT_ACTIVE_KID: "missing" }).validate("issuer", true),
    ).toThrow(/identifier/);
    expect(() =>
      codec({ ...consumer, TRIXUS_JWT_LEGACY_RS_ACCEPT_UNTIL: "tomorrow" }).validate(
        "verifier",
        true,
      ),
    ).toThrow(/deadline/);
  });
});
