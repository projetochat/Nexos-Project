import { gatewayAtCapacity, privateSfuUrl } from "./capacity-policy.mjs";
/** Own HTTPS/WebRTC ingress. The private SFU has no public signaling/admin listener. */
import fs from "node:fs";
import path from "node:path";
import https from "node:https";
import http from "node:http";
import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { WebSocket, WebSocketServer } from "ws";
const read = (name) => fs.readFileSync(process.env[name], "utf8").trim();
const gatewaySecret = read("TRIXUS_GATEWAY_SECRET_FILE"),
  sfuKey = read("TRIXUS_SFU_KEY_FILE"),
  sfuSecret = read("TRIXUS_SFU_SECRET_FILE");
if (gatewaySecret.length < 32 || sfuSecret.length < 32) throw Error("INVALID_GATEWAY_AUTHORITY");
const origins = new Set((process.env.TRIXUS_CALL_ALLOWED_ORIGINS ?? "").split(",").filter(Boolean));
const backend = new URL(process.env.TRIXUS_CALL_AUTHORITY_URL),
  sfu = privateSfuUrl(process.env.TRIXUS_CALL_SFU_UPSTREAM_URL),
  assets = path.resolve(process.env.TRIXUS_CALL_GUEST_ASSETS ?? "/app/guest");
if (!["http:", "https:"].includes(backend.protocol) || backend.username || backend.password)
  throw Error("INVALID_PRIVATE_AUTHORITY");
const loopbackHttp = process.env.TRIXUS_CALL_GATEWAY_LOOPBACK_HTTP === "true";
const child = spawn("/livekit-server", ["--config", process.env.TRIXUS_SFU_CONFIG_FILE], {
  stdio: ["ignore", "ignore", "ignore"],
});
let server;
let stopping = false;
let upgrades = 0;
const peers = new Set();
function failClosed() {
  if (stopping) return;
  stopping = true;
  for (const p of peers) {
    p.client?.terminate();
    p.upstream?.terminate();
  }
  child.kill("SIGTERM");
  setTimeout(() => child.kill("SIGKILL"), 2000).unref();
  server?.close();
  process.exitCode = 1;
}
child.once("error", failClosed);
child.once("exit", () => {
  if (!stopping) failClosed();
});
function jwt(grant) {
  const encode = (v) => Buffer.from(JSON.stringify(v)).toString("base64url"),
    now = Math.floor(Date.now() / 1000),
    value =
      encode({ alg: "HS256", typ: "JWT" }) +
      "." +
      encode({
        iss: sfuKey,
        sub: "trixus-gateway-control",
        nbf: now - 5,
        exp: now + 30,
        video: grant,
      });
  return value + "." + createHmac("sha256", sfuSecret).update(value).digest("base64url");
}
async function remove(peer) {
  try {
    const response = await fetch(new URL("/twirp/livekit.RoomService/RemoveParticipant", sfu), {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(2000),
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + jwt({ roomAdmin: true, room: peer.room }),
      },
      body: JSON.stringify({ room: peer.room, identity: peer.identity }),
    });
    await response.body?.cancel();
    if (!response.ok && response.status !== 404) throw Error("REMOVE_FAILED");
  } catch {
    failClosed();
  }
}
async function authorize(id, token, established) {
  const timestamp = String(Date.now()),
    nonce = randomBytes(16).toString("hex"),
    canonical = JSON.stringify({ id, token, established, timestamp, nonce }),
    signature = createHmac("sha256", gatewaySecret).update(canonical).digest("hex");
  const response = await fetch(new URL("/api/internal/calls/" + id + "/media-authority", backend), {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(2500),
    headers: {
      "Content-Type": "application/json",
      "x-trixus-time": timestamp,
      "x-trixus-nonce": nonce,
      "x-trixus-signature": signature,
    },
    body: JSON.stringify({ token, established }),
  });
  if (!response.ok) {
    await response.body?.cancel();
    const error = Error("AUTHORITY_UNAVAILABLE");
    error.denied = [400, 401, 403, 404].includes(response.status);
    throw error;
  }
  const body = await boundedResponse(response, 2048);
  const value = JSON.parse(body);
  if (
    value.allowed !== true ||
    typeof value.identity !== "string" ||
    typeof value.room !== "string" ||
    Date.parse(value.expiresAt) <= Date.now()
  )
    throw Error("INVALID_AUTHORITY_REPLY");
  return value;
}
function mediaRequest(request) {
  const url = new URL(request.url, "https://own.invalid"),
    match = /^\/call-media\/([a-f0-9-]{36})(\/rtc(?:\/v1)?(?:\/validate)?)$/i.exec(url.pathname),
    token =
      url.searchParams.get("access_token") ??
      (request.headers.authorization ?? "").replace(/^Bearer /, "");
  if (!match || !token || token.length > 12000) throw Error("INVALID_MEDIA_REQUEST");
  return { id: match[1], token, url: new URL(match[2] + url.search, sfu) };
}
function headers(response) {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
}
async function boundedResponse(response, limit) {
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    if (size > limit) {
      await response.body?.cancel().catch(() => {});
      throw Error("RESPONSE_TOO_LARGE");
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}
async function boundedBody(request) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 750000) throw Error("BODY_TOO_LARGE");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
server = (loopbackHttp ? http : https).createServer(
  loopbackHttp
    ? {}
    : {
        key: fs.readFileSync(process.env.TRIXUS_TLS_KEY_FILE),
        cert: fs.readFileSync(process.env.TRIXUS_TLS_CERT_FILE),
        minVersion: "TLSv1.2",
      },
  async (request, response) => {
    headers(response);
    try {
      const origin = request.headers.origin;
      if (origin && !origins.has(origin)) {
        response.writeHead(403);
        response.end();
        return;
      }
      if (origin) {
        response.setHeader("Access-Control-Allow-Origin", origin);
        response.setHeader("Vary", "Origin");
      }
      if (request.method === "OPTIONS") {
        response.setHeader("Access-Control-Allow-Methods", "GET, POST");
        response.setHeader("Access-Control-Allow-Headers", "content-type, authorization");
        response.writeHead(204);
        response.end();
        return;
      }
      const url = new URL(request.url, "https://own.invalid");
      if (url.pathname === "/health" && request.method === "GET") {
        response.end(stopping ? "unavailable" : "ready");
        return;
      }
      if (url.pathname.startsWith("/call-media/")) {
        if (request.method !== "GET") throw Error("METHOD_NOT_ALLOWED");
        const target = mediaRequest(request);
        await authorize(target.id, target.token, false);
        const upstream = await fetch(target.url, {
          signal: AbortSignal.timeout(5000),
          redirect: "error",
        });
        const data = await boundedResponse(upstream, 65536);
        response.writeHead(upstream.status, { "Content-Type": "application/json" });
        response.end(data);
        return;
      }
      if (
        /^\/api\/public\/calls\/[a-f0-9-]{36}(?:\/(?:group(?:\/(?:request|join|leave|transcription(?:\/(?:consent|chunks))?))?|request|join|signals|end|transcription(?:\/(?:consent|chunks))?))?$/i.test(
          url.pathname,
        ) &&
        ["GET", "POST"].includes(request.method)
      ) {
        const body = request.method === "POST" ? await boundedBody(request) : undefined,
          upstream = await fetch(new URL(url.pathname + url.search, backend), {
            method: request.method,
            redirect: "error",
            signal: AbortSignal.timeout(15000),
            headers: {
              "Content-Type": "application/json",
              Authorization: String(request.headers.authorization ?? ""),
            },
            body,
          });
        let size = 0;
        const chunks = [];
        for await (const chunk of upstream.body ?? []) {
          size += chunk.length;
          if (size > 2097152) throw Error("RESPONSE_TOO_LARGE");
          chunks.push(chunk);
        }
        response.writeHead(upstream.status, { "Content-Type": "application/json" });
        response.end(Buffer.concat(chunks));
        return;
      }
      if (request.method !== "GET") throw Error("METHOD_NOT_ALLOWED");
      let file;
      if (/^\/chamada\/[a-f0-9-]{36}$/i.test(url.pathname)) file = path.join(assets, "index.html");
      else if (/^\/assets\/[A-Za-z0-9_.-]+\.(js|css|woff2|png|svg)$/.test(url.pathname))
        file = path.join(assets, url.pathname.slice(1));
      else {
        response.writeHead(404);
        response.end();
        return;
      }
      if (!file.startsWith(assets + path.sep)) throw Error("INVALID_ASSET");
      const info = fs.statSync(file);
      if (!info.isFile() || info.size > 8388608) throw Error("INVALID_ASSET");
      const extension = path.extname(file);
      response.setHeader(
        "Content-Type",
        {
          ".html": "text/html; charset=utf-8",
          ".js": "text/javascript",
          ".css": "text/css",
          ".woff2": "font/woff2",
          ".png": "image/png",
          ".svg": "image/svg+xml",
        }[extension] ?? "application/octet-stream",
      );
      response.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://*.pps.whatsapp.net https://*.fbcdn.net; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      );
      fs.createReadStream(file)
        .on("error", () => response.destroy())
        .pipe(response);
    } catch {
      response.writeHead(503);
      response.end("Chamada temporariamente indisponível.");
    }
  },
);
server.requestTimeout = 20000;
server.headersTimeout = 10000;
server.maxHeadersCount = 32;
const websocket = new WebSocketServer({
  noServer: true,
  maxPayload: 1048576,
  perMessageDeflate: false,
});
server.on("upgrade", async (request, socket, head) => {
  let reserved = false;
  try {
    if (request.headers.origin && !origins.has(request.headers.origin))
      throw Error("INVALID_ORIGIN");
    if (stopping || gatewayAtCapacity(peers.size, upgrades)) throw Error("GATEWAY_CAPACITY");
    upgrades++;
    reserved = true;
    const target = mediaRequest(request),
      authority = await authorize(target.id, target.token, false);
    if (stopping) throw Error("GATEWAY_CLOSED");
    if ([...peers].some((p) => p.identity === authority.identity && p.room === authority.room))
      throw Error("PARTICIPANT_RECONNECT_PENDING");
    websocket.handleUpgrade(request, socket, head, (client) => {
      const upstream = new WebSocket(target.url.href.replace(/^http:/, "ws:"), {
          maxPayload: 1048576,
          perMessageDeflate: false,
        }),
        peer = {
          ...authority,
          id: target.id,
          token: target.token,
          client,
          upstream,
          failures: 0,
          checking: false,
        };
      peers.add(peer);
      const queued = [];
      let queuedBytes = 0;
      const close = () => {
        if (peer.closing) return;
        peer.closing = true;
        client.terminate();
        upstream.terminate();
        void remove(peer).finally(() => peers.delete(peer));
      };
      upstream.on("open", () => {
        for (const item of queued) upstream.send(item.data, { binary: item.binary });
        queued.length = 0;
      });
      client.on("message", (data, binary) => {
        if (upstream.readyState === WebSocket.OPEN) {
          if (upstream.bufferedAmount > 2097152) {
            close();
            return;
          }
          upstream.send(data, { binary });
        } else {
          queuedBytes += data.length;
          if (queuedBytes > 1048576) {
            close();
          } else queued.push({ data, binary });
        }
      });
      upstream.on("message", (data, binary) => {
        if (client.readyState === WebSocket.OPEN) {
          if (client.bufferedAmount > 2097152) {
            close();
            return;
          }
          client.send(data, { binary });
        }
      });
      client.on("close", close);
      client.on("error", close);
      upstream.on("close", close);
      upstream.on("error", close);
    });
  } catch {
    socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
  } finally {
    if (reserved) upgrades = Math.max(0, upgrades - 1);
  }
});
const timer = setInterval(() => {
  for (const peer of peers) {
    if (peer.checking || peer.closing) continue;
    peer.checking = true;
    void authorize(peer.id, peer.token, true)
      .then(() => {
        peer.failures = 0;
      })
      .catch(async (error) => {
        if (!peers.has(peer)) return;
        if (error.denied || ++peer.failures >= 3) {
          await remove(peer);
          peer.client.terminate();
          peer.upstream.terminate();
          peers.delete(peer);
        }
      })
      .finally(() => {
        peer.checking = false;
      });
  }
}, 2000);
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => {
    clearInterval(timer);
    stopping = true;
    for (const p of peers) {
      p.client.terminate();
      p.upstream.terminate();
    }
    server.close();
    child.kill("SIGTERM");
    setTimeout(() => child.kill("SIGKILL"), 2000).unref();
  });
server.listen(Number(process.env.PORT ?? 8443), loopbackHttp ? "127.0.0.1" : "0.0.0.0");
