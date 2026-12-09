import {
  BadGatewayException,
  BadRequestException,
  GatewayTimeoutException,
  UnauthorizedException,
} from "@nestjs/common";
import type { GetrakCredentials } from "./getrak-credentials.service";
import { getrakEgressFetch } from "./getrak-egress-fetch";

const TOKEN_URL = "https://api.getrak.com/newkoauth/oauth/token";
const SUBSCRIBE_URL = "https://api.getrak.com/v1.0/realtime/subscribe";
const MAX_SSE_EVENT_CHARS = 256_000;
const TIMEOUT_MS = 12_000;

export type GetrakToken = { accessToken: string; expiresIn: number };
export type GetrakProbeResult = {
  authenticated: true;
  subscriptionAccepted: true;
  protocol: "sse";
};
type Fetcher = typeof fetch;

export async function requestGetrakToken(
  credentials: GetrakCredentials,
  fetcher: Fetcher = getrakEgressFetch,
): Promise<GetrakToken> {
  const body = new URLSearchParams({
    grant_type: "password",
    username: `${credentials.username}@${credentials.central}`,
    password: credentials.password,
  });
  const response = await fetchWithTimeout(fetcher, TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${credentials.centralToken}`,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body,
  });
  if (response.status === 401 || response.status === 403)
    throw new UnauthorizedException({ code: "GETRAK_AUTH_REJECTED" });
  if (!response.ok)
    throw new BadGatewayException({ code: "GETRAK_TOKEN_REQUEST_FAILED", status: response.status });
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new BadGatewayException({ code: "GETRAK_TOKEN_RESPONSE_INVALID" });
  }
  const p = payload as Record<string, unknown>;
  if (
    typeof p.access_token !== "string" ||
    !p.access_token ||
    p.access_token.length > 8192 ||
    typeof p.expires_in !== "number" ||
    !Number.isInteger(p.expires_in) ||
    p.expires_in < 1 ||
    p.expires_in > 86400 ||
    (typeof p.token_type === "string" && p.token_type.toLowerCase() !== "bearer")
  )
    throw new BadGatewayException({ code: "GETRAK_TOKEN_RESPONSE_INVALID" });
  return { accessToken: p.access_token, expiresIn: p.expires_in };
}

/** A short, cancellable probe; it never leaves a permanent subscription running. */
export async function probeGetrakRealtime(
  credentials: GetrakCredentials,
  filters: { clientId?: string; vehicleId?: string },
  fetcher: Fetcher = getrakEgressFetch,
): Promise<GetrakProbeResult> {
  const token = await requestGetrakToken(credentials, fetcher);
  try {
    const response = await openGetrakRealtimeStream(token.accessToken, filters, fetcher);
    const reader = response.body?.getReader();
    if (!reader) throw new BadGatewayException({ code: "GETRAK_SUBSCRIPTION_BODY_MISSING" });
    let firstChunk: Awaited<ReturnType<typeof reader.read>>;
    try {
      firstChunk = await readFirstChunk(reader);
    } catch (error) {
      await reader.cancel().catch(() => undefined);
      throw error;
    }
    await reader.cancel().catch(() => undefined);
    if (firstChunk.done || !firstChunk.value?.byteLength)
      throw new BadGatewayException({ code: "GETRAK_SUBSCRIPTION_EMPTY" });
    return { authenticated: true, subscriptionAccepted: true, protocol: "sse" };
  } finally {
    token.accessToken = "";
  }
}

export async function openGetrakRealtimeStream(
  accessToken: string,
  filters: { clientId?: string; vehicleId?: string },
  fetcher: Fetcher = getrakEgressFetch,
  signal?: AbortSignal,
) {
  const { clientId, vehicleId } = filterPair(filters);
  const response = await fetchWithTimeout(fetcher, SUBSCRIBE_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "text/event-stream",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      filters: {
        client_id: { values: clientId ? [clientId] : [] },
        vehicle_id: { values: vehicleId ? [vehicleId] : [] },
      },
      topics: [{ name: "telemetry", actions: ["occurrence:new"] }],
    }),
    signal,
  });
  if (response.status === 401 || response.status === 403)
    throw new UnauthorizedException({ code: "GETRAK_SUBSCRIPTION_REJECTED" });
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new BadGatewayException({ code: "GETRAK_SUBSCRIPTION_FAILED", status: response.status });
  }
  if (!(response.headers.get("content-type")?.toLowerCase() ?? "").includes("text/event-stream")) {
    await response.body?.cancel().catch(() => undefined);
    throw new BadGatewayException({ code: "GETRAK_SUBSCRIPTION_PROTOCOL_INVALID" });
  }
  if (!signal || !response.body) return response;
  const source = response.body,
    reader = source.getReader();
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    signal.removeEventListener("abort", abort);
  };
  const abort = () => {
    void reader.cancel().catch(() => undefined);
    cleanup();
  };
  if (signal.aborted) abort();
  else signal.addEventListener("abort", abort, { once: true });
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const part = await reader.read();
        if (part.done) {
          cleanup();
          controller.close();
        } else controller.enqueue(part.value);
      } catch (error) {
        cleanup();
        controller.error(error);
      }
    },
    async cancel(reason) {
      cleanup();
      await reader.cancel(reason).catch(() => undefined);
    },
  });
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

export type SseMessage = { event: string; data: string; id?: string; retry?: number };
/** Incremental SSE parser; supports split UTF-8 chunks, comments, multiline data and bounded events. */
export async function* parseSse(
  stream: ReadableStream<Uint8Array>,
  maxEventChars = MAX_SSE_EVENT_CHARS,
  onHeartbeat?: () => void,
): AsyncGenerator<SseMessage> {
  const reader = stream.getReader(),
    decoder = new TextDecoder();
  let buffer = "",
    event = "",
    id: string | undefined,
    retry: number | undefined,
    data: string[] = [];
  const dispatch = (): SseMessage | undefined => {
    if (!data.length) {
      event = "";
      retry = undefined;
      return undefined;
    }
    const message = {
      event: event || "message",
      data: data.join("\n"),
      ...(id === undefined ? {} : { id }),
      ...(retry === undefined ? {} : { retry }),
    };
    event = "";
    retry = undefined;
    data = [];
    return message;
  };
  try {
    while (true) {
      const next = await reader.read();
      buffer += next.done ? decoder.decode() : decoder.decode(next.value, { stream: true });
      if (buffer.length > maxEventChars && !buffer.includes("\n\n") && !buffer.includes("\r\n\r\n"))
        throw new Error("SSE event exceeds limit");
      let separator: RegExpExecArray | null;
      const delimiters = /\r?\n\r?\n/g;
      while ((separator = delimiters.exec(buffer))) {
        const block = buffer.slice(0, separator.index);
        buffer = buffer.slice(separator.index + separator[0].length);
        delimiters.lastIndex = 0;
        if (block.length > maxEventChars) throw new Error("SSE event exceeds limit");
        for (const line of block.split(/\r?\n/)) {
          if (!line) continue;
          if (line.startsWith(":")) {
            onHeartbeat?.();
            continue;
          }
          const colon = line.indexOf(":"),
            field = colon < 0 ? line : line.slice(0, colon),
            value = colon < 0 ? "" : line.slice(colon + 1).replace(/^ /, "");
          if (field === "event") event = value.slice(0, 128);
          else if (field === "data") {
            if (data.reduce((n, part) => n + part.length, 0) + value.length > maxEventChars)
              throw new Error("SSE event exceeds limit");
            data.push(value);
          } else if (field === "id" && !value.includes("\0")) id = value.slice(0, 1024);
          else if (field === "retry" && /^\d{1,7}$/.test(value)) retry = Number(value);
        }
        const message = dispatch();
        if (message) yield message;
      }
      if (next.done) break;
    }
    if (buffer.trim()) throw new Error("Incomplete SSE event");
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

function filterPair(filters: { clientId?: string; vehicleId?: string }) {
  const clientId = optionalFilter(filters.clientId),
    vehicleId = optionalFilter(filters.vehicleId);
  if (Boolean(clientId) !== Boolean(vehicleId))
    throw new BadRequestException({ code: "GETRAK_FILTER_PAIR_REQUIRED" });
  return { clientId, vehicleId };
}
function optionalFilter(value: unknown) {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (normalized.length > 191 || /[\r\n]/.test(normalized))
    throw new BadRequestException({ code: "GETRAK_FILTER_INVALID" });
  return normalized;
}
async function fetchWithTimeout(fetcher: Fetcher, url: string, init: RequestInit) {
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const externalSignal = init.signal;
  const abortFromCaller = () => controller.abort();
  if (externalSignal?.aborted) controller.abort();
  else externalSignal?.addEventListener("abort", abortFromCaller, { once: true });
  try {
    return await fetcher(url, { ...init, signal: controller.signal, redirect: "error" });
  } catch (error) {
    if (controller.signal.aborted)
      throw new GatewayTimeoutException({ code: "GETRAK_REQUEST_TIMEOUT" });
    // Fetch implementations often wrap socket/TLS failures in `cause`. Only
    // persist a bounded machine code; never log the exception message or URL.
    let current: unknown = error;
    let causeCode: string | undefined;
    for (let depth = 0; depth < 4 && current && typeof current === "object"; depth++) {
      const candidate =
        "code" in current && typeof current.code === "string"
          ? current.code
          : current instanceof Error
            ? current.message
            : undefined;
      if (candidate && /^[A-Z][A-Z0-9_]{1,79}$/.test(candidate)) {
        causeCode = candidate;
        break;
      }
      current = "cause" in current ? current.cause : undefined;
    }
    throw new BadGatewayException({
      code: "GETRAK_TRANSPORT_FAILED",
      ...(causeCode ? { causeCode } : {}),
    });
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", abortFromCaller);
  }
}
function readFirstChunk(
  reader: ReadableStreamDefaultReader<Uint8Array>,
): Promise<Awaited<ReturnType<typeof reader.read>>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new GatewayTimeoutException({ code: "GETRAK_SSE_FIRST_EVENT_TIMEOUT" })),
      5_000,
    );
    reader.read().then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
