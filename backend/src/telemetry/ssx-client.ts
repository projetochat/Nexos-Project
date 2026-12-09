import { BadGatewayException, BadRequestException, Logger } from "@nestjs/common";
import type { SsxCredentials } from "./ssx-credentials.service";

const BASE_URL = "https://integration.systemsatx.com.br";
const logger = new Logger("SsxClient");
type Fetcher = typeof fetch;
export type SsxRuleViolation = {
  IdRuleViolation: number;
  RuleIntegrationCode: string | null;
  TrackedUnitIntegrationCode: string | null;
  IdTrackedUnitType: number;
  InitialDate: string;
  LatitudeStartViolation?: number | null;
  LongitudeStartViolation?: number | null;
  TelemetryList?: Array<{
    IdTelemetry: number;
    Minimum?: number | null;
    Average?: number | null;
    Maximum?: number | null;
  }> | null;
};
export type SsxToken = { accessToken: string; expiresIn: number };

const DOTNET_UNIX_EPOCH_TICKS = 621_355_968_000_000_000n;
const DOTNET_TICKS_PER_SECOND = 10_000_000n;
const MAX_SAFE_INTEGER_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

function expiresInSeconds(payloadText: string, rawExpiresIn: unknown, nowMs = Date.now()) {
  const numericValue =
    typeof rawExpiresIn === "number"
      ? rawExpiresIn
      : typeof rawExpiresIn === "string" && rawExpiresIn.trim() !== ""
        ? Number(rawExpiresIn)
        : Number.NaN;
  if (Number.isSafeInteger(numericValue) && numericValue > 0) return numericValue;

  // SSX currently serializes its absolute .NET expiration ticks into the
  // `ExpiresIn` field. Preserve the integer lexeme because JSON.parse loses
  // precision for this int64 value.
  const match = payloadText.match(/"ExpiresIn"\s*:\s*(\d{16,})/i);
  if (match) {
    try {
      const expirationTicks = BigInt(match[1]);
      const nowTicks = BigInt(Math.trunc(nowMs)) * 10_000n + DOTNET_UNIX_EPOCH_TICKS;
      const remainingTicks = expirationTicks - nowTicks;
      const remainingSeconds = remainingTicks / DOTNET_TICKS_PER_SECOND;
      if (remainingSeconds > 0n && remainingSeconds <= MAX_SAFE_INTEGER_BIGINT)
        return Number(remainingSeconds);
    } catch {
      // Fall through to a short cache lifetime for an unknown format.
    }
  }

  // Use the token immediately, but do not cache it for an unknown duration.
  return 60;
}

export async function requestSsxToken(
  credentials: SsxCredentials,
  fetcher: Fetcher = fetch,
): Promise<SsxToken> {
  const url = new URL("/Login", BASE_URL);
  // Users often paste the username value straight from a Postman URL, where
  // the email separator is already encoded as %40. Decode that separator
  // before URLSearchParams encodes the query once for the SSX request.
  const username = credentials.username.includes("@")
    ? credentials.username
    : credentials.username.replace(/%40/gi, "@");
  url.searchParams.set("Username", username);
  url.searchParams.set("Password", credentials.password);
  if (credentials.hashCentral) url.searchParams.set("Hashcentral", credentials.hashCentral);
  if (credentials.hashAuth) url.searchParams.set("HashAuth", credentials.hashAuth);
  if (credentials.clientIntegrationCodeBus)
    url.searchParams.set("ClientIntegrationCodeBus", credentials.clientIntegrationCodeBus);
  let response: Response;
  try {
    response = await fetcher(url, {
      method: "POST",
      headers: { Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new BadGatewayException({ code: "SSX_LOGIN_UNREACHABLE" });
  }
  // This is an upstream SSX credential rejection, not a Trixus session failure.
  // Returning 401 here makes the browser clear the user's Trixus session.
  if (response.status === 401 || response.status === 403)
    throw new BadRequestException({
      code: "SSX_LOGIN_REJECTED",
      message:
        "A SSX recusou a autenticação. Confira o usuário, a senha e o HashAuth; se o usuário não for um e-mail, confira também o Hashcentral.",
    });
  if (!response.ok) {
    const upstreamStatus = response.status;
    await response.body?.cancel().catch(() => undefined);
    logger.warn(
      JSON.stringify({ event: "upstream_login_non_ok", route: "/Login", upstreamStatus }),
    );
    throw new BadGatewayException({
      code: "SSX_LOGIN_FAILED",
      status: upstreamStatus,
      message: `A SSX retornou HTTP ${upstreamStatus} durante o login.`,
    });
  }
  let payload: unknown;
  let payloadText: string;
  try {
    payloadText = await response.text();
    payload = JSON.parse(payloadText);
  } catch {
    throw new BadGatewayException({ code: "SSX_LOGIN_PROTOCOL_INVALID" });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload))
    throw new BadGatewayException({
      code: "SSX_LOGIN_PROTOCOL_INVALID",
      message: "A SSX respondeu em um formato de autenticação inválido.",
    });
  const result = payload as Record<string, unknown>;
  if (typeof result.AccessToken !== "string" || !result.AccessToken.trim()) {
    if (typeof result.Message === "string")
      throw new BadRequestException({
        code: "SSX_LOGIN_REJECTED",
        message:
          "A SSX respondeu sem um token de acesso. Confira o usuário, a senha e o HashAuth; se o usuário não for um e-mail, confira também o Hashcentral.",
      });
    throw new BadGatewayException({
      code: "SSX_LOGIN_PROTOCOL_INVALID",
      message: "A SSX respondeu, mas não retornou o token de acesso esperado.",
    });
  }
  return {
    accessToken: result.AccessToken,
    expiresIn: expiresInSeconds(payloadText, result.ExpiresIn),
  };
}

export async function listSsxRuleViolations(
  accessToken: string,
  from: string,
  fetcher: Fetcher = fetch,
): Promise<SsxRuleViolation[]> {
  const url = new URL("/Tracking/RuleViolation/v2/List", BASE_URL);
  let response: Response;
  try {
    response = await fetcher(url, {
      method: "POST",
      // The official SSX Tracking Integration OpenAPI declares an Authorization
      // API key and instructs clients to send the JWT with the Bearer prefix.
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        { PropertyName: "InitialDate", Condition: "GreaterThanOrEqualTo", Value: from },
      ]),
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new BadGatewayException({ code: "SSX_RULES_UNREACHABLE" });
  }
  // Keep upstream authorization failures distinct from Trixus authentication
  // and distinguish an invalid SSX token from an explicit permission denial.
  if (response.status === 401)
    throw new BadRequestException({
      code: "SSX_RULES_TOKEN_REJECTED",
      message:
        "A SSX emitiu o token, mas o endpoint de ocorrências o rejeitou como inválido (HTTP 401). Confira se o token é aceito para essa API e se a credencial foi emitida para a integração correta.",
    });
  if (response.status === 403)
    throw new BadRequestException({
      code: "SSX_RULES_PERMISSION_DENIED",
      message:
        "A SSX autenticou a solicitação, mas negou acesso à consulta de ocorrências (HTTP 403). Confira a liberação do produto WebService e a integração SSX Tracking Integration na central.",
    });
  if (response.status === 204) return [];
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new BadGatewayException({ code: "SSX_RULES_FAILED", status: response.status });
  }
  const body = await response.text();
  if (body.length > 5_000_000)
    throw new BadGatewayException({ code: "SSX_RULES_RESPONSE_TOO_LARGE" });
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    throw new BadGatewayException({ code: "SSX_RULES_PROTOCOL_INVALID" });
  }
  if (!Array.isArray(payload) || payload.length > 10_000)
    throw new BadGatewayException({ code: "SSX_RULES_PROTOCOL_INVALID" });
  return payload as SsxRuleViolation[];
}

export async function probeSsx(credentials: SsxCredentials, fetcher: Fetcher = fetch) {
  const token = await requestSsxToken(credentials, fetcher);
  const rows = await listSsxRuleViolations(token.accessToken, new Date().toISOString(), fetcher);
  return { authenticated: true as const, queryAccepted: true as const, rowsObserved: rows.length };
}
