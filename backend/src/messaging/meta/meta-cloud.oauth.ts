import { BadRequestException } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";

export function metaState() {
  const value = randomBytes(32).toString("base64url");
  return { value, hash: metaStateHash(value) };
}
export function metaStateHash(value: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(value))
    throw new BadRequestException("Autorização Meta inválida ou expirada.");
  return createHash("sha256").update(value).digest("hex");
}
export function metaPublicBase(value: string | undefined) {
  let url: URL;
  try {
    url = new URL(value ?? "");
  } catch {
    throw new BadRequestException(
      "Configure o endereço público HTTPS deste ambiente antes de autorizar a Meta.",
    );
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  )
    throw new BadRequestException("Configure um endereço público HTTPS válido para a Meta.");
  return url.origin;
}
export function metaAuthorizationUrl(input: {
  appId: string;
  configId: string;
  graphVersion: string;
  state: string;
  publicBase: string;
}) {
  if (
    !/^\d{5,30}$/.test(input.appId) ||
    !/^\d{5,30}$/.test(input.configId) ||
    !/^v\d{2}\.0$/.test(input.graphVersion)
  )
    throw new BadRequestException("Revise a configuração de login do aplicativo Meta.");
  metaStateHash(input.state);
  const url = new URL(`https://www.facebook.com/${input.graphVersion}/dialog/oauth`);
  url.search = new URLSearchParams({
    client_id: input.appId,
    config_id: input.configId,
    response_type: "code",
    redirect_uri: metaPublicBase(input.publicBase) + "/api/messaging/meta/oauth/callback",
    state: input.state,
  }).toString();
  return url.toString();
}
