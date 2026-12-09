import {
  BadRequestException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

export type SsxCredentials = {
  username: string;
  password: string;
  hashCentral: string;
  hashAuth: string;
  clientIntegrationCodeBus: string;
};
export type SsxCredentialEnvelope = { version: 1; iv: string; tag: string; ciphertext: string };

@Injectable()
export class SsxCredentialsService {
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  seal(value: SsxCredentials, tenantId: string, integrationId: string): SsxCredentialEnvelope {
    const normalized = validateSsxCredentials(value);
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

  open(box: SsxCredentialEnvelope, tenantId: string, integrationId: string): SsxCredentials {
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
      return validateSsxCredentials(value);
    } catch {
      throw new ServiceUnavailableException("Não foi possível acessar a credencial SSX.");
    }
  }

  private key() {
    const raw = this.config.get<string>("GETRAK_CREDENTIALS_ENCRYPTION_KEY")?.trim() ?? "";
    const root = decodeKey(raw);
    if (root.length !== 32)
      throw new ServiceUnavailableException(
        "A chave de proteção das credenciais de telemetria não está configurada no DEV.",
      );
    const aiRaw = this.config.get<string>("AI_CREDENTIALS_ENCRYPTION_KEY")?.trim() ?? "";
    const aiKey = aiRaw ? decodeKey(aiRaw) : Buffer.alloc(0);
    if (aiKey.length === 32 && aiKey.equals(root))
      throw new ServiceUnavailableException(
        "A chave de telemetria deve ser distinta da chave de credenciais de IA.",
      );
    return Buffer.from(
      hkdfSync(
        "sha256",
        root,
        Buffer.from("trixus.telemetry.credentials.v1"),
        Buffer.from("ssx"),
        32,
      ),
    );
  }

  private aad(tenantId: string, integrationId: string) {
    return Buffer.from(JSON.stringify(["trixus.telemetry.ssx", 1, tenantId, integrationId]));
  }
}

export function validateSsxCredentials(value: unknown): SsxCredentials {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new BadRequestException("Dados de autenticação SSX inválidos.");
  const v = value as Record<string, unknown>;
  const fields = [
    "username",
    "password",
    "hashCentral",
    "hashAuth",
    "clientIntegrationCodeBus",
  ] as const;
  if (Object.keys(v).some((key) => !fields.includes(key as (typeof fields)[number])))
    throw new BadRequestException("Dados de autenticação SSX inválidos.");
  const result: SsxCredentials = {
    username: clean(v.username),
    password: typeof v.password === "string" ? v.password : "",
    hashCentral: clean(v.hashCentral),
    hashAuth: clean(v.hashAuth),
    clientIntegrationCodeBus: clean(v.clientIntegrationCodeBus),
  };
  const usernameIsEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result.username);
  if (
    !result.username ||
    result.username.length > 1024 ||
    !result.password.trim() ||
    result.password.length > 1024 ||
    /[\r\n]/.test(result.username) ||
    /[\r\n]/.test(result.password)
  )
    throw new BadRequestException("Informe o usuário e a senha SSX.");
  if (!usernameIsEmail && !result.hashCentral)
    throw new BadRequestException(
      "Informe o Hash da Central SSX quando o usuário não for um e-mail.",
    );
  if (
    !result.hashAuth ||
    result.hashAuth.length > 1024 ||
    result.hashCentral.length > 1024 ||
    result.clientIntegrationCodeBus.length > 191 ||
    [result.hashCentral, result.hashAuth, result.clientIntegrationCodeBus].some((x) =>
      /[\r\n]/.test(x),
    )
  )
    throw new BadRequestException("Informe o HashAuth da integração SSX e revise os campos.");
  return result;
}

function clean(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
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
