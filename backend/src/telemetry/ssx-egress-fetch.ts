import { request as httpRequest, type ClientRequest } from "node:http";
import { request as httpsRequest, Agent } from "node:https";
import { connect as tlsConnect } from "node:tls";
import type { Duplex } from "node:stream";

const SSX_HOST = "integration.systemsatx.com.br";
const SSX_ORIGIN = `https://${SSX_HOST}`;
const MAX_RESPONSE_BYTES = 5_000_000;
const MAX_PROXY_HEADERS = 4096;

function relaySettings() {
  let relay: URL;
  try {
    relay = new URL(process.env.SSX_EGRESS_RELAY_URL ?? "");
  } catch {
    throw new Error("SSX_EGRESS_RELAY_UNAVAILABLE");
  }
  const token = process.env.SSX_EGRESS_RELAY_TOKEN ?? "";
  if (
    relay.protocol !== "http:" ||
    relay.hostname !== "ssx-egress-relay" ||
    relay.port !== "18381" ||
    relay.pathname !== "/" ||
    relay.username ||
    relay.password ||
    relay.search ||
    relay.hash ||
    !/^[A-Za-z0-9_-]{43}$/.test(token)
  )
    throw new Error("SSX_EGRESS_RELAY_UNAVAILABLE");
  return { host: relay.hostname, port: Number(relay.port), token };
}

function connectTunnel(
  options: Record<string, unknown>,
  callback: (error: Error | null, socket?: Duplex) => void,
) {
  const targetHost = String(options.hostname ?? options.host ?? "").toLowerCase();
  const targetPort = Number(options.port ?? 443);
  if (targetHost !== SSX_HOST || targetPort !== 443) {
    callback(new Error("SSX_EGRESS_TARGET_REJECTED"));
    return null;
  }
  let relay: ReturnType<typeof relaySettings>;
  try {
    relay = relaySettings();
  } catch {
    callback(new Error("SSX_EGRESS_RELAY_UNAVAILABLE"));
    return null;
  }
  const tunnel = httpRequest({
    host: relay.host,
    port: relay.port,
    method: "CONNECT",
    path: `${SSX_HOST}:443`,
    headers: {
      Host: `${SSX_HOST}:443`,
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
      return fail(new Error("SSX_EGRESS_TUNNEL_REJECTED"));
    }
    if (head.length) socket.unshift(head);
    const tls = tlsConnect({
      socket,
      servername: SSX_HOST,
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
  tunnel.once("timeout", () => tunnel.destroy(new Error("SSX_EGRESS_TUNNEL_TIMEOUT")));
  tunnel.once("error", fail);
  tunnel.end();
  return null;
}

class SsxTunnelAgent extends Agent {
  override createConnection(
    options: Record<string, unknown>,
    callback: (error: Error | null, socket?: Duplex) => void,
  ): Duplex | null {
    return connectTunnel(options, callback);
  }
}

const ssxAgent = new SsxTunnelAgent({ keepAlive: false, maxSockets: 4 });

/** SSX-only fetch adapter. Other hosts, paths, methods, and proxy fallback are rejected. */
export const ssxEgressFetch: typeof fetch = async (input, init) => {
  const sourceRequest = input instanceof Request ? input : undefined;
  let url: URL;
  try {
    url = new URL(sourceRequest ? sourceRequest.url : String(input));
  } catch {
    throw new Error("SSX_EGRESS_REQUEST_REJECTED");
  }
  const method = String(init?.method ?? sourceRequest?.method ?? "GET").toUpperCase();
  if (
    url.origin !== SSX_ORIGIN ||
    !["/Login", "/Tracking/RuleViolation/v2/List"].includes(url.pathname) ||
    method !== "POST" ||
    url.username ||
    url.password ||
    url.hash ||
    init?.redirect !== "error"
  )
    throw new Error("SSX_EGRESS_REQUEST_REJECTED");

  const suppliedHeaders = new Headers(sourceRequest?.headers);
  new Headers(init?.headers).forEach((value, name) => suppliedHeaders.set(name, value));
  const headers: Record<string, string> = {};
  for (const name of ["accept", "authorization", "content-type"]) {
    const value = suppliedHeaders.get(name);
    if (value) headers[name] = value;
  }
  const body = typeof init?.body === "string" ? init.body : undefined;
  if (init?.body !== undefined && body === undefined)
    throw new Error("SSX_EGRESS_REQUEST_REJECTED");
  if (body !== undefined) headers["content-length"] = String(Buffer.byteLength(body));

  const signal = init?.signal ?? sourceRequest?.signal;
  if (signal?.aborted) throw signal.reason ?? new Error("SSX_EGRESS_ABORTED");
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
        hostname: SSX_HOST,
        port: 443,
        method,
        path: `${url.pathname}${url.search}`,
        headers,
        agent: ssxAgent,
        rejectUnauthorized: true,
        maxHeaderSize: MAX_PROXY_HEADERS,
      },
      (response) => {
        const chunks: Buffer[] = [];
        let bytes = 0;
        response.on("data", (part: Buffer | Uint8Array | string) => {
          const chunk = Buffer.isBuffer(part) ? part : Buffer.from(part);
          bytes += chunk.byteLength;
          if (bytes > MAX_RESPONSE_BYTES) {
            response.destroy(new Error("SSX_EGRESS_RESPONSE_TOO_LARGE"));
            return;
          }
          chunks.push(chunk);
        });
        response.once("error", fail);
        response.once("end", () => {
          if (settled) return;
          settled = true;
          cleanup();
          const upstreamStatus = response.statusCode ?? 502;
          // Fetch Response rejects informational (1xx) statuses. Some upstream
          // intermediaries can surface one as the terminal response; convert it
          // to a gateway error rather than throwing from the HTTP callback and
          // taking down the telemetry process.
          const supportedStatus = upstreamStatus >= 200 && upstreamStatus <= 599;
          const status = supportedStatus ? upstreamStatus : 502;
          const safeHeaders = new Headers();
          const contentType = response.headers["content-type"];
          if (supportedStatus && typeof contentType === "string")
            safeHeaders.set("content-type", contentType);
          const payload = supportedStatus ? Buffer.concat(chunks) : null;
          resolve(
            new Response(status === 204 || status === 304 ? null : payload, {
              status,
              statusText: supportedStatus ? response.statusMessage : undefined,
              headers: safeHeaders,
            }),
          );
        });
      },
    );
    const abort = () => request.destroy(new Error("SSX_EGRESS_ABORTED"));
    request.once("error", fail);
    signal?.addEventListener("abort", abort, { once: true });
    if (body !== undefined) request.write(body);
    request.end();
  });
};
