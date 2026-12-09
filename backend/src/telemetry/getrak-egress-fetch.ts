import { request as httpRequest, type ClientRequest } from "node:http";
import { request as httpsRequest, Agent } from "node:https";
import { Readable } from "node:stream";
import { connect as tlsConnect } from "node:tls";
import type { Duplex } from "node:stream";

const GETRAK_HOST = "api.getrak.com";
const GETRAK_ORIGIN = `https://${GETRAK_HOST}`;
const RELAY_HOST = "getrak-egress-relay";
const RELAY_PORT = 18382;
const MAX_PROXY_HEADERS = 4096;

function relaySettings() {
  let relay: URL;
  try {
    relay = new URL(process.env.GETRAK_EGRESS_RELAY_URL ?? "");
  } catch {
    throw new Error("GETRAK_EGRESS_RELAY_UNAVAILABLE");
  }
  const token = process.env.GETRAK_EGRESS_RELAY_TOKEN ?? "";
  if (
    relay.protocol !== "http:" ||
    relay.hostname !== RELAY_HOST ||
    relay.port !== String(RELAY_PORT) ||
    relay.pathname !== "/" ||
    relay.username ||
    relay.password ||
    relay.search ||
    relay.hash ||
    !/^[A-Za-z0-9_-]{43}$/.test(token)
  )
    throw new Error("GETRAK_EGRESS_RELAY_UNAVAILABLE");
  return { host: relay.hostname, port: RELAY_PORT, token };
}

function connectTunnel(
  options: Record<string, unknown>,
  callback: (error: Error | null, socket?: Duplex) => void,
) {
  const targetHost = String(options.hostname ?? options.host ?? "").toLowerCase();
  const targetPort = Number(options.port ?? 443);
  if (targetHost !== GETRAK_HOST || targetPort !== 443) {
    callback(new Error("GETRAK_EGRESS_TARGET_REJECTED"));
    return null;
  }
  let relay: ReturnType<typeof relaySettings>;
  try {
    relay = relaySettings();
  } catch {
    callback(new Error("GETRAK_EGRESS_RELAY_UNAVAILABLE"));
    return null;
  }
  const tunnel = httpRequest({
    host: relay.host,
    port: relay.port,
    method: "CONNECT",
    path: `${GETRAK_HOST}:443`,
    headers: {
      Host: `${GETRAK_HOST}:443`,
      "Proxy-Authorization": `Bearer ${relay.token}`,
    },
    timeout: 5000,
    maxHeaderSize: MAX_PROXY_HEADERS,
  });
  let completed = false;
  const fail = (error: Error) => {
    if (completed) return;
    completed = true;
    callback(error);
  };
  tunnel.once("connect", (response, socket, head) => {
    if (response.statusCode !== 200 || head.length > MAX_PROXY_HEADERS) {
      socket.destroy();
      return fail(new Error("GETRAK_EGRESS_TUNNEL_REJECTED"));
    }
    if (head.length) socket.unshift(head);
    const tls = tlsConnect({
      socket,
      servername: GETRAK_HOST,
      rejectUnauthorized: true,
      ALPNProtocols: ["http/1.1"],
    });
    tls.once("secureConnect", () => {
      if (completed) return tls.destroy();
      completed = true;
      callback(null, tls);
    });
    tls.once("error", fail);
  });
  tunnel.once("timeout", () => tunnel.destroy(new Error("GETRAK_EGRESS_TUNNEL_TIMEOUT")));
  tunnel.once("error", fail);
  tunnel.end();
  return null;
}

class GetrakTunnelAgent extends Agent {
  override createConnection(
    options: Record<string, unknown>,
    callback: (error: Error | null, socket?: Duplex) => void,
  ): Duplex | null {
    return connectTunnel(options, callback);
  }
}

const agent = new GetrakTunnelAgent({ keepAlive: false, maxSockets: 4 });

/** Fixed-host/path/method HTTPS adapter. There is deliberately no direct-fetch fallback. */
export const getrakEgressFetch: typeof fetch = async (input, init) => {
  const sourceRequest = input instanceof Request ? input : undefined;
  let url: URL;
  try {
    url = new URL(sourceRequest ? sourceRequest.url : String(input));
  } catch {
    throw new Error("GETRAK_EGRESS_REQUEST_REJECTED");
  }
  const method = String(init?.method ?? sourceRequest?.method ?? "GET").toUpperCase();
  if (
    url.origin !== GETRAK_ORIGIN ||
    !["/newkoauth/oauth/token", "/v1.0/realtime/subscribe"].includes(url.pathname) ||
    method !== "POST" ||
    url.username ||
    url.password ||
    url.hash ||
    init?.redirect !== "error"
  )
    throw new Error("GETRAK_EGRESS_REQUEST_REJECTED");

  const suppliedHeaders = new Headers(sourceRequest?.headers);
  new Headers(init?.headers).forEach((value, name) => suppliedHeaders.set(name, value));
  const headers: Record<string, string> = {};
  for (const name of ["accept", "authorization", "content-type"]) {
    const value = suppliedHeaders.get(name);
    if (value) headers[name] = value;
  }
  const body =
    typeof init?.body === "string"
      ? init.body
      : init?.body instanceof URLSearchParams
        ? init.body.toString()
        : undefined;
  if (init?.body !== undefined && init.body !== null && body === undefined)
    throw new Error("GETRAK_EGRESS_REQUEST_REJECTED");
  if (body !== undefined) headers["content-length"] = String(Buffer.byteLength(body));

  const signal = init?.signal ?? sourceRequest?.signal;
  if (signal?.aborted) throw signal.reason ?? new Error("GETRAK_EGRESS_ABORTED");
  return await new Promise<Response>((resolve, reject) => {
    let settled = false;
    const cleanup = () => signal?.removeEventListener("abort", abort);
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const request = httpsRequest(
      {
        protocol: "https:",
        hostname: GETRAK_HOST,
        port: 443,
        method,
        path: `${url.pathname}${url.search}`,
        headers,
        agent,
        rejectUnauthorized: true,
        maxHeaderSize: MAX_PROXY_HEADERS,
      },
      (response) => {
        if (settled) return response.destroy();
        settled = true;
        cleanup();
        const safeHeaders = new Headers();
        for (const key of ["content-type", "cache-control"]) {
          const value = response.headers[key];
          if (typeof value === "string") safeHeaders.set(key, value);
        }
        const status = response.statusCode ?? 502;
        const bodyStream =
          status === 204 || status === 304
            ? null
            : (Readable.toWeb(response) as ReadableStream<Uint8Array>);
        resolve(
          new Response(bodyStream, {
            status,
            statusText: response.statusMessage,
            headers: safeHeaders,
          }),
        );
      },
    );
    const abort = () => request.destroy(new Error("GETRAK_EGRESS_ABORTED"));
    request.once("error", fail);
    signal?.addEventListener("abort", abort, { once: true });
    if (body !== undefined) request.write(body);
    request.end();
  });
};
