import { createPrivateKey, createPublicKey } from "node:crypto";
import type { JwtService, JwtSignOptions } from "@nestjs/jwt";
import {
  PUBLIC_RING,
  REFRESH_RING,
  activeKey,
  deadline,
  header,
  normalizePublicKey,
  tokenKeyring,
  type TokenConfiguration,
} from "./token-keyring";
import type { JwtPayload } from "./auth.types";

type TokenSlot = "JWT_SECRET" | "JWT_REFRESH_SECRET";
type Configuration = TokenConfiguration;
const ISSUER = "trixus-identity";

/** Cryptography only: active sessions, tenant scope and permissions stay with callers. */
export class TokenCodec {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: Configuration,
  ) {}

  async sign(payload: JwtPayload, slot: TokenSlot, expiresIn: JwtSignOptions["expiresIn"]) {
    this.assertIssuer();
    if (slot === "JWT_REFRESH_SECRET") {
      const ring = tokenKeyring(this.config, REFRESH_RING);
      const active = ring ? activeKey(this.config, ring, "TRIXUS_REFRESH_ACTIVE_KID") : null;
      return this.jwt.signAsync(payload, {
        secret: active?.key ?? this.secret(slot),
        algorithm: "HS256",
        ...(active ? { keyid: active.kid } : {}),
        expiresIn,
      });
    }
    if (!this.asymmetric())
      return this.jwt.signAsync(payload, { secret: this.secret(slot), expiresIn });
    const ring = tokenKeyring(this.config, PUBLIC_RING);
    const active = ring ? activeKey(this.config, ring, "TRIXUS_JWT_ACTIVE_KID") : null;
    return this.jwt.signAsync(payload, {
      privateKey: this.privateKey(active?.key),
      algorithm: "RS256",
      issuer: ISSUER,
      ...(active ? { keyid: active.kid } : {}),
      expiresIn,
    });
  }

  async verify(token: string, slot: TokenSlot): Promise<JwtPayload> {
    if (slot === "JWT_REFRESH_SECRET") {
      this.assertIssuer();
      const ring = tokenKeyring(this.config, REFRESH_RING);
      if (!ring)
        return this.jwt.verifyAsync<JwtPayload>(token, {
          secret: this.secret(slot),
          algorithms: ["HS256"],
        });
      const h = header(token);
      if (h.alg !== "HS256") throw new Error("Invalid refresh token algorithm.");
      const key =
        h.kid === undefined
          ? this.legacyKey("TRIXUS_REFRESH_LEGACY_ACCEPT_UNTIL", this.secret(slot))
          : ring.get(h.kid as string);
      if (!key) throw new Error("Unknown Identity refresh key.");
      const result = await this.jwt.verifyAsync<JwtPayload>(token, {
        secret: key,
        algorithms: ["HS256"],
      });
      this.assertExpiration(result);
      return result;
    }
    if (!this.asymmetric())
      return this.jwt.verifyAsync<JwtPayload>(token, {
        secret: this.secret(slot),
        algorithms: ["HS256"],
      });
    const h = header(token);
    if (h.alg === "HS256") return this.verifyLegacyAccess(token, h);
    if (h.alg !== "RS256") throw new Error("Invalid Identity token algorithm.");
    const ring = tokenKeyring(this.config, PUBLIC_RING);
    const publicKey = ring
      ? h.kid === undefined
        ? this.legacyKey("TRIXUS_JWT_LEGACY_RS_ACCEPT_UNTIL", this.publicKey())
        : ring.get(h.kid as string)
      : h.kid === undefined
        ? this.publicKey()
        : undefined;
    if (!publicKey) throw new Error("Unknown Identity public key.");
    const payload = await this.jwt.verifyAsync<JwtPayload>(token, {
      publicKey,
      algorithms: ["RS256"],
      issuer: ISSUER,
      audience: ["trixus-tenant", "trixus-platform"],
    });
    this.assertExpiration(payload);
    return payload;
  }

  private assertExpiration(payload: JwtPayload) {
    if (!Number.isSafeInteger(payload.exp)) throw new Error("Invalid token expiration.");
  }
  private legacyKey(setting: string, key: string) {
    if (Date.now() >= deadline(this.config, setting))
      throw new Error("Identity compatibility window closed.");
    return key;
  }
  private legacyAccessWindow() {
    const before = deadline(this.config, "TRIXUS_JWT_LEGACY_HS_ISSUED_BEFORE");
    const until = deadline(this.config, "TRIXUS_JWT_LEGACY_HS_ACCEPT_UNTIL");
    if (before > Date.now() + 60_000 || until <= before || until - before > 15 * 60_000)
      throw new Error("Invalid Identity legacy access window.");
    return { before, until };
  }
  private async verifyLegacyAccess(token: string, h: Record<string, unknown>) {
    this.assertIssuer();
    if (h.kid !== undefined) throw new Error("Invalid legacy access key.");
    const { before, until } = this.legacyAccessWindow();
    if (Date.now() >= until) throw new Error("Identity compatibility window closed.");
    const payload = await this.jwt.verifyAsync<JwtPayload & { iat?: number }>(token, {
      secret: this.secret("JWT_SECRET"),
      algorithms: ["HS256"],
    });
    this.assertExpiration(payload);
    if (
      !Number.isSafeInteger(payload.iat) ||
      payload.iat! * 1000 > before ||
      payload.exp! * 1000 > until ||
      payload.exp! - payload.iat! > 900
    )
      throw new Error("Invalid legacy access lifetime.");
    return payload;
  }

  validate(role: "issuer" | "verifier", production: boolean) {
    const flag = this.config.get<string>("TRIXUS_JWT_ASYMMETRIC_ENABLED");
    if (flag !== undefined && flag !== "true" && flag !== "false")
      throw new Error("Invalid asymmetric token configuration.");
    if (this.asymmetric()) {
      if ((this.config.get<string>("TRIXUS_AUTH_TOKEN_ROLE") ?? "issuer") !== role)
        throw new Error("Invalid service token role.");
      const ring = tokenKeyring(this.config, PUBLIC_RING);
      if (!ring) {
        if (
          this.config.get<string>("TRIXUS_JWT_ACTIVE_KID") !== undefined ||
          this.config.get<string>("TRIXUS_JWT_LEGACY_RS_ACCEPT_UNTIL") !== undefined
        )
          throw new Error("Public rotation settings require a key ring.");
        this.publicKey();
      }
      if (this.config.get<string>("TRIXUS_JWT_LEGACY_RS_ACCEPT_UNTIL")) {
        deadline(this.config, "TRIXUS_JWT_LEGACY_RS_ACCEPT_UNTIL");
        this.publicKey();
      }
      if (role === "verifier") {
        for (const name of [
          "JWT_SECRET",
          "JWT_REFRESH_SECRET",
          "TRIXUS_JWT_PRIVATE_KEY",
          REFRESH_RING,
          "TRIXUS_REFRESH_ACTIVE_KID",
          "TRIXUS_REFRESH_LEGACY_ACCEPT_UNTIL",
          "TRIXUS_JWT_LEGACY_HS_ACCEPT_UNTIL",
          "TRIXUS_JWT_LEGACY_HS_ISSUED_BEFORE",
        ]) {
          if (this.config.get<string>(name))
            throw new Error("Verifier must not receive signing secrets.");
        }
        return;
      }
      const active = ring ? activeKey(this.config, ring, "TRIXUS_JWT_ACTIVE_KID") : null;
      this.privateKey(active?.key);
      if (
        this.config.get<string>("TRIXUS_JWT_LEGACY_HS_ACCEPT_UNTIL") ||
        this.config.get<string>("TRIXUS_JWT_LEGACY_HS_ISSUED_BEFORE")
      ) {
        this.legacyAccessWindow();
        const legacy = this.secret("JWT_SECRET");
        if (
          production &&
          (legacy.length < 32 || legacy === this.config.get<string>("JWT_REFRESH_SECRET"))
        )
          throw new Error("Invalid legacy access secret.");
      }
      this.validateRefresh(production);

      return;
    }
    if (
      this.config.get<string>(PUBLIC_RING) !== undefined ||
      this.config.get<string>("TRIXUS_JWT_ACTIVE_KID") !== undefined
    )
      throw new Error("Public key ring requires asymmetric tokens.");
    if (
      this.config.get<string>("TRIXUS_JWT_LEGACY_HS_ACCEPT_UNTIL") !== undefined ||
      this.config.get<string>("TRIXUS_JWT_LEGACY_HS_ISSUED_BEFORE") !== undefined ||
      this.config.get<string>("TRIXUS_JWT_LEGACY_RS_ACCEPT_UNTIL") !== undefined
    )
      throw new Error("Access compatibility requires asymmetric tokens.");
    const access = this.secret("JWT_SECRET");
    const refresh = this.config.get<string>("JWT_REFRESH_SECRET");
    this.validateRefresh(production);
    if (production && (access.length < 32 || access === refresh))
      throw new Error("Invalid service signing secrets.");
  }

  private asymmetric() {
    return this.config.get<string>("TRIXUS_JWT_ASYMMETRIC_ENABLED") === "true";
  }

  private assertIssuer() {
    if (this.config.get<string>("TRIXUS_AUTH_TOKEN_ROLE") === "verifier")
      throw new Error("Token issuance and refresh are restricted to Identity.");
  }

  private secret(name: TokenSlot) {
    const value = this.config.get<string>(name);
    if (!value || value.startsWith("change-me")) throw new Error(`${name} must be configured.`);
    return value;
  }

  private validateRefresh(production: boolean) {
    const ring = tokenKeyring(this.config, REFRESH_RING);
    if (ring) {
      activeKey(this.config, ring, "TRIXUS_REFRESH_ACTIVE_KID");
      const access = this.config.get<string>("JWT_SECRET");
      if (access && [...ring.values()].includes(access))
        throw new Error("Access and refresh signing keys must differ.");
      if (this.config.get<string>("JWT_REFRESH_SECRET")) {
        deadline(this.config, "TRIXUS_REFRESH_LEGACY_ACCEPT_UNTIL");
        if (this.secret("JWT_REFRESH_SECRET").length < 32)
          throw new Error("Invalid refresh secret.");
      }
    } else {
      if (
        this.config.get<string>("TRIXUS_REFRESH_ACTIVE_KID") !== undefined ||
        this.config.get<string>("TRIXUS_REFRESH_LEGACY_ACCEPT_UNTIL") !== undefined
      )
        throw new Error("Refresh rotation settings require a key ring.");
      const refresh = this.secret("JWT_REFRESH_SECRET");
      if (production && refresh.length < 32) throw new Error("Invalid refresh secret.");
    }
  }
  private publicKey() {
    return normalizePublicKey(this.config.get<string>("TRIXUS_JWT_PUBLIC_KEY"));
  }

  private privateKey(expectedPublicKey?: string) {
    try {
      const value = this.config.get<string>("TRIXUS_JWT_PRIVATE_KEY");
      if (!value) throw new Error();
      const key = createPrivateKey(value);
      if (key.asymmetricKeyType !== "rsa" || (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048)
        throw new Error();
      if (
        createPublicKey(key).export({ type: "spki", format: "pem" }).toString() !==
        (expectedPublicKey ?? this.publicKey())
      )
        throw new Error();
      return value;
    } catch {
      throw new Error("Invalid Identity signing key pair.");
    }
  }
}
