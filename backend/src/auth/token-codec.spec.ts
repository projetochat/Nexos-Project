import { generateKeyPairSync } from "node:crypto";
import { JwtService } from "@nestjs/jwt";
import { describe, expect, it } from "vitest";
import { TokenCodec } from "./token-codec";
import type { JwtPayload } from "./auth.types";

const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const publicKey = keys.publicKey.export({ type: "spki", format: "pem" }).toString();
const privateKey = keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const jwt = new JwtService();
const payload: JwtPayload = {
  sub: "synthetic-user",
  tenantId: "tenant-a",
  membershipId: "membership-a",
  roleId: "role-a",
  roleKey: "agent",
  platformRole: "USER",
  surface: "tenant",
  aud: "trixus-tenant",
  typ: "access",
  sid: "session-a",
};
const legacy = {
  JWT_SECRET: "synthetic-access-key-32-characters",
  JWT_REFRESH_SECRET: "synthetic-refresh-key-32-characters",
};
const issuerSettings = {
  TRIXUS_JWT_ASYMMETRIC_ENABLED: "true",
  TRIXUS_JWT_PUBLIC_KEY: publicKey,
  TRIXUS_JWT_PRIVATE_KEY: privateKey,
  JWT_REFRESH_SECRET: legacy.JWT_REFRESH_SECRET,
};
const verifierSettings = {
  TRIXUS_JWT_ASYMMETRIC_ENABLED: "true",
  TRIXUS_AUTH_TOKEN_ROLE: "verifier",
  TRIXUS_JWT_PUBLIC_KEY: publicKey,
};
function codec(settings: Record<string, string | undefined>) {
  return new TokenCodec(jwt, { get: <T>(name: string) => settings[name] as T | undefined });
}

describe("Identity token cryptography", () => {
  it("preserves legacy HS issuance and independent refresh slot", async () => {
    const c = codec(legacy);
    const access = await c.sign(payload, "JWT_SECRET", "15m");
    expect(await c.verify(access, "JWT_SECRET")).toMatchObject(payload);
    await expect(c.verify(access, "JWT_REFRESH_SECRET")).rejects.toThrow();
    const refresh = await c.sign({ ...payload, typ: "refresh" }, "JWT_REFRESH_SECRET", "7d");
    expect(await c.verify(refresh, "JWT_REFRESH_SECRET")).toMatchObject({ typ: "refresh" });
    await expect(c.verify(refresh, "JWT_SECRET")).rejects.toThrow();
  });

  it.each(["access", "tenant_selection", "password_setup"] as const)(
    "verifies real RS256 %s with only public material",
    async (typ) => {
      const token = await codec(issuerSettings).sign({ ...payload, typ }, "JWT_SECRET", "10m");
      const verifier = codec(verifierSettings);
      verifier.validate("verifier", true);
      expect(await verifier.verify(token, "JWT_SECRET")).toMatchObject({ ...payload, typ });
      await expect(verifier.sign(payload, "JWT_SECRET", "15m")).rejects.toThrow(/restricted/);
      await expect(
        verifier.sign({ ...payload, typ: "refresh" }, "JWT_REFRESH_SECRET", "7d"),
      ).rejects.toThrow(/restricted/);
      await expect(verifier.verify(token, "JWT_REFRESH_SECRET")).rejects.toThrow(/restricted/);
    },
  );

  it("keeps refresh exclusively on Identity and rejects slot substitution", async () => {
    const c = codec(issuerSettings);
    c.validate("issuer", true);
    const token = await c.sign({ ...payload, typ: "refresh" }, "JWT_REFRESH_SECRET", "7d");
    expect(await c.verify(token, "JWT_REFRESH_SECRET")).toMatchObject({ typ: "refresh" });
    await expect(c.verify(token, "JWT_SECRET")).rejects.toThrow();
    const access = await c.sign(payload, "JWT_SECRET", "15m");
    await expect(c.verify(access, "JWT_REFRESH_SECRET")).rejects.toThrow();
  });

  it("rejects legacy/forged HMAC instead of falling back from RS256", async () => {
    const verifier = codec(verifierSettings);
    const oldToken = await codec(legacy).sign(payload, "JWT_SECRET", "15m");
    const forged = await jwt.signAsync(payload, {
      secret: Buffer.from(publicKey),
      algorithm: "HS256",
      expiresIn: "15m",
    });
    await expect(verifier.verify(oldToken, "JWT_SECRET")).rejects.toThrow();
    await expect(verifier.verify(forged, "JWT_SECRET")).rejects.toThrow();
    const hs512 = await jwt.signAsync(payload, { secret: legacy.JWT_SECRET, algorithm: "HS512" });
    await expect(codec(legacy).verify(hs512, "JWT_SECRET")).rejects.toThrow();
  });

  it("rejects unsigned, tampered and expired tokens", async () => {
    const c = codec(issuerSettings),
      verifier = codec(verifierSettings);
    const token = await c.sign(payload, "JWT_SECRET", "15m");
    const parts = token.split(".");
    parts[1] = Buffer.from(JSON.stringify({ ...payload, tenantId: "tenant-b" })).toString(
      "base64url",
    );
    await expect(verifier.verify(parts.join("."), "JWT_SECRET")).rejects.toThrow();
    const unsigned = `${Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url")}.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.`;
    await expect(verifier.verify(unsigned, "JWT_SECRET")).rejects.toThrow();
    const expired = await c.sign(payload, "JWT_SECRET", -1);
    await expect(verifier.verify(expired, "JWT_SECRET")).rejects.toMatchObject({
      name: "TokenExpiredError",
    });
  });

  it.each([{ issuer: "other-identity", expiresIn: "15m" }, { issuer: "trixus-identity" }] as const)(
    "requires Identity issuer and finite lifetime: %j",
    async (options) => {
      const token = await jwt.signAsync(payload, { privateKey, algorithm: "RS256", ...options });
      await expect(codec(verifierSettings).verify(token, "JWT_SECRET")).rejects.toThrow();
    },
  );

  it("rejects an unrelated audience", async () => {
    const token = await jwt.signAsync(
      { ...payload, aud: "foreign-app" },
      { privateKey, algorithm: "RS256", issuer: "trixus-identity", expiresIn: "15m" },
    );
    await expect(codec(verifierSettings).verify(token, "JWT_SECRET")).rejects.toThrow();
  });

  it("rejects missing, private-as-public and malformed keys without exposing material", async () => {
    for (const value of [undefined, privateKey, "synthetic-invalid-material"]) {
      expect(() =>
        codec({ ...verifierSettings, TRIXUS_JWT_PUBLIC_KEY: value }).validate("verifier", true),
      ).toThrow("Invalid Identity public key.");
    }
    expect(() =>
      codec({ ...issuerSettings, TRIXUS_JWT_PRIVATE_KEY: "synthetic-invalid" }).validate(
        "issuer",
        true,
      ),
    ).toThrow("Invalid Identity signing key pair.");
    expect(() =>
      codec({ ...issuerSettings, TRIXUS_JWT_PRIVATE_KEY: undefined }).validate("issuer", true),
    ).toThrow();
  });

  it("rejects wrong, weak and non-RSA key pairs", async () => {
    const wrong = generateKeyPairSync("rsa", { modulusLength: 2048 });
    expect(() =>
      codec({
        ...issuerSettings,
        TRIXUS_JWT_PRIVATE_KEY: wrong.privateKey
          .export({ type: "pkcs8", format: "pem" })
          .toString(),
      }).validate("issuer", true),
    ).toThrow();
    for (const key of [
      generateKeyPairSync("rsa", { modulusLength: 1024 }).publicKey,
      generateKeyPairSync("ec", { namedCurve: "prime256v1" }).publicKey,
    ]) {
      expect(() =>
        codec({
          ...verifierSettings,
          TRIXUS_JWT_PUBLIC_KEY: key.export({ type: "spki", format: "pem" }).toString(),
        }).validate("verifier", true),
      ).toThrow();
    }
  });

  it("refuses leaked signing credentials and mismatched service roles", () => {
    for (const name of ["JWT_SECRET", "JWT_REFRESH_SECRET", "TRIXUS_JWT_PRIVATE_KEY"]) {
      expect(() =>
        codec({ ...verifierSettings, [name]: "synthetic-forbidden" }).validate("verifier", true),
      ).toThrow(/must not receive/);
    }
    expect(() => codec(issuerSettings).validate("verifier", true)).toThrow(/role/);
    expect(() => codec(verifierSettings).validate("issuer", true)).toThrow(/role/);
  });
});
