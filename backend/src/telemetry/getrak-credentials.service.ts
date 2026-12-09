import {
  BadRequestException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export type GetrakCredentials = {
  centralToken: string;
  username: string;
  central: string;
  password: string;
};
export type GetrakCredentialEnvelope = { version: 1; iv: string; tag: string; ciphertext: string };

@Injectable()
export class GetrakCredentialsService {
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  seal(
    value: GetrakCredentials,
    tenantId: string,
    integrationId: string,
  ): GetrakCredentialEnvelope {
    const normalized = validateCredentials(value);
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key(), iv);
    cipher.setAAD(this.aad(tenantId, integrationId));
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(normalized), "utf8"),
      cipher.final(),
    ]);
    return {
      version: 1,
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      ciphertext: ciphertext.toString("base64"),
    };
  }

  open(box: GetrakCredentialEnvelope, tenantId: string, integrationId: string): GetrakCredentials {
    try {
      if (box?.version !== 1 || typeof box.ciphertext !== "string" || box.ciphertext.length > 8192)
        throw Error();
      const iv = Buffer.from(box.iv, "base64"),
        tag = Buffer.from(box.tag, "base64");
      if (iv.length !== 12 || tag.length !== 16) throw Error();
      const decipher = createDecipheriv("aes-256-gcm", this.key(), iv);
      decipher.setAAD(this.aad(tenantId, integrationId));
      decipher.setAuthTag(tag);
      const value = JSON.parse(
        Buffer.concat([
          decipher.update(Buffer.from(box.ciphertext, "base64")),
          decipher.final(),
        ]).toString("utf8"),
      );
      return validateCredentials(value);
    } catch {
      throw new ServiceUnavailableException("Não foi possível acessar a credencial Getrak.");
    }
  }

  private key() {
    const raw = this.config.get<string>("GETRAK_CREDENTIALS_ENCRYPTION_KEY")?.trim() ?? "";
    const key = decodeKey(raw);
    if (key.length !== 32)
      throw new ServiceUnavailableException(
        "A chave de proteção das credenciais Getrak não está configurada no DEV.",
      );
    const aiRaw = this.config.get<string>("AI_CREDENTIALS_ENCRYPTION_KEY")?.trim() ?? "";
    const aiKey = aiRaw ? decodeKey(aiRaw) : Buffer.alloc(0);
    if (aiKey.length === 32 && aiKey.equals(key))
      throw new ServiceUnavailableException(
        "A chave Getrak deve ser distinta da chave de credenciais de IA.",
      );
    return key;
  }

  private aad(tenantId: string, integrationId: string) {
    return Buffer.from(JSON.stringify(["trixus.telemetry.getrak", 1, tenantId, integrationId]));
  }
}

export function validateCredentials(value: unknown): GetrakCredentials {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new BadRequestException("Dados de autenticação Getrak inválidos.");
  const v = value as Record<string, unknown>;
  const fields = ["centralToken", "username", "central", "password"] as const;
  if (Object.keys(v).some((key) => !fields.includes(key as (typeof fields)[number])))
    throw new BadRequestException("Dados de autenticação Getrak inválidos.");
  const result: GetrakCredentials = {
    centralToken: typeof v.centralToken === "string" ? v.centralToken.trim() : "",
    username: typeof v.username === "string" ? v.username.trim() : "",
    central: typeof v.central === "string" ? v.central.trim() : "",
    password: typeof v.password === "string" ? v.password : "",
  };
  if (
    [result.centralToken, result.username, result.central].some(
      (secret) => !secret || secret.length > 1024,
    ) ||
    !result.password.trim() ||
    result.password.length > 1024 ||
    /[\r\n]/.test(result.centralToken)
  )
    throw new BadRequestException("Dados de autenticação Getrak inválidos.");
  return result;
}

function decodeKey(raw: string) {
  if (/^[0-9a-f]{64}$/i.test(raw)) return Buffer.from(raw, "hex");
  if (!/^[A-Za-z0-9+/]{43}=?$/.test(raw)) return Buffer.alloc(0);
  const decoded = Buffer.from(raw, "base64");
  return decoded.length === 32 &&
    decoded.toString("base64").replace(/=+$/, "") === raw.replace(/=+$/, "")
    ? decoded
    : Buffer.alloc(0);
}
