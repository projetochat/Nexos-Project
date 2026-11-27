import { Inject, Injectable, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
export type MetaSecretBox = { version: 1; iv: string; tag: string; ciphertext: string };
@Injectable()
export class MetaCredentialsService {
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}
  ready() {
    return /^[a-f0-9]{64}$/i.test(this.config.get<string>("META_CREDENTIALS_ENCRYPTION_KEY") ?? "");
  }
  private key() {
    const value = this.config.get<string>("META_CREDENTIALS_ENCRYPTION_KEY");
    if (!value || !this.ready())
      throw new ServiceUnavailableException(
        "A proteção das credenciais da API Oficial ainda precisa ser configurada neste ambiente.",
      );
    return Buffer.from(value, "hex");
  }
  seal(value: unknown, tenantId: string, resourceId: string): MetaSecretBox {
    const iv = randomBytes(12),
      cipher = createCipheriv("aes-256-gcm", this.key(), iv);
    cipher.setAAD(Buffer.from(`trixus:meta:v1:${tenantId}:${resourceId}`));
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(value), "utf8"),
      cipher.final(),
    ]);
    return {
      version: 1,
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      ciphertext: ciphertext.toString("base64"),
    };
  }
  open<T>(box: MetaSecretBox, tenantId: string, resourceId: string): T {
    try {
      if (box.version !== 1) throw new Error("version");
      const decipher = createDecipheriv("aes-256-gcm", this.key(), Buffer.from(box.iv, "base64"));
      decipher.setAAD(Buffer.from(`trixus:meta:v1:${tenantId}:${resourceId}`));
      decipher.setAuthTag(Buffer.from(box.tag, "base64"));
      return JSON.parse(
        Buffer.concat([
          decipher.update(Buffer.from(box.ciphertext, "base64")),
          decipher.final(),
        ]).toString("utf8"),
      );
    } catch {
      throw new ServiceUnavailableException(
        "Não foi possível acessar as credenciais da API Oficial.",
      );
    }
  }
}
