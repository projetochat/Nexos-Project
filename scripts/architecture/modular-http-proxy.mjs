import { createServer, request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { randomUUID } from "node:crypto";

function pattern(path) {
  if (
    typeof path !== "string" ||
    !path.startsWith("/api/") ||
    path.includes("?") ||
    path.includes("#")
  )
    throw Error("INVALID_PROXY_ROUTE");
  return new RegExp(
    "^" +
      path
        .split("/")
        .map((part) =>
          part.startsWith(":") ? "[^/]+" : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        )
        .join("/") +
      "/?$",
  );
}
/** Native streaming proxy. No body parsing, retries, fanout, credential lookup or tenant authorization. */
function forwardHeaders(headers, upgrade = false) {
  const result = { ...headers };
  const hop = new Set([
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
    ...String(headers.connection ?? "")
      .toLowerCase()
      .split(",")
      .map((value) => value.trim()),
  ]);
  for (const key of Object.keys(result)) if (hop.has(key.toLowerCase())) delete result[key];
  if (upgrade) {
    result.connection = "Upgrade";
    result.upgrade = "websocket";
  }
  return result;
}

/** Convert only the response filename to an ASCII/RFC 5987 representation.
 * Incoming HTTP field bytes are Latin-1; accept valid UTF-8 wire filenames too.
 * Invalid syntax is rejected by the existing generic 502 response boundary.
 */
export function normalizeResponseContentDisposition(value) {
  if (value === undefined) return value;
  if (typeof value !== "string" || /[\x00-\x1f\x7f]/.test(value))
    throw Error("INVALID_RESPONSE_CONTENT_DISPOSITION");
  const parts = [];
  let part = "",
    quoted = false,
    escaped = false;
  for (const character of value) {
    if (escaped) {
      part += character;
      escaped = false;
      continue;
    }
    if (quoted && character === "\\") {
      part += character;
      escaped = true;
      continue;
    }
    if (character === '"') quoted = !quoted;
    if (character === ";" && !quoted) {
      parts.push(part);
      part = "";
    } else part += character;
  }
  if (quoted || escaped) throw Error("INVALID_RESPONSE_CONTENT_DISPOSITION");
  parts.push(part);
  if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(parts[0].trim()))
    throw Error("INVALID_RESPONSE_CONTENT_DISPOSITION");
  const filenameIndex = parts.findIndex(
    (item, index) => index > 0 && /^\s*filename\s*=/i.test(item),
  );
  // RFC 5987 headers already encoded by the upstream stay byte-for-byte unchanged.
  if (filenameIndex < 0 || !/[^\x20-\x7e]/.test(parts[filenameIndex])) return value;
  const raw = parts[filenameIndex].replace(/^\s*filename\s*=\s*/i, "").trim();
  let filename;
  if (raw.startsWith('"')) {
    if (!raw.endsWith('"')) throw Error("INVALID_RESPONSE_CONTENT_DISPOSITION");
    filename = raw.slice(1, -1).replace(/\\(.)/g, "$1");
  } else {
    if (/[\s"\\]/.test(raw)) throw Error("INVALID_RESPONSE_CONTENT_DISPOSITION");
    filename = raw;
  }
  // Recover UTF-8 sent on the wire only when it round-trips exactly; genuine
  // Latin-1 accents are otherwise kept as their original Unicode code points.
  if ([...filename].every((character) => character.codePointAt(0) <= 255)) {
    const bytes = Buffer.from(filename, "latin1"),
      decoded = bytes.toString("utf8");
    if (Buffer.from(decoded, "utf8").equals(bytes)) filename = decoded;
  }
  const fallback =
    filename
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .replace(/[^\x20-\x7e]/gu, "_")
      .replace(/["\\]/g, "_") || "download";
  const extended = encodeURIComponent(filename).replace(
    /[!'()*]/g,
    (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase(),
  );
  parts[filenameIndex] = ` filename="${fallback}"`;
  // An existing valid filename* is authoritative and is not overwritten.
  if (!parts.some((item, index) => index > 0 && /^\s*filename\*\s*=/i.test(item)))
    parts.splice(filenameIndex + 1, 0, ` filename*=UTF-8''${extended}`);
  return parts.join(";");
}
function forwardResponseHeaders(headers) {
  const result = forwardHeaders(headers);
  if (result["content-disposition"] !== undefined)
    result["content-disposition"] = normalizeResponseContentDisposition(
      result["content-disposition"],
    );
  return result;
}

export function createModularProxy(config) {
  if (
    config?.schemaVersion !== 1 ||
    config.activationApproved !== false ||
    !Array.isArray(config.routes) ||
    !config.routes.length ||
    !Number.isSafeInteger(config.upstreamTimeoutMs) ||
    config.upstreamTimeoutMs < 50 ||
    config.upstreamTimeoutMs > 600000
  )
    throw Error("EXPLICIT_PROXY_REHEARSAL_CONFIG_REQUIRED");
  const drainTimeoutMs = config.drainTimeoutMs ?? 5000;
  if (!Number.isSafeInteger(drainTimeoutMs) || drainTimeoutMs < 50 || drainTimeoutMs > 60000)
    throw Error("INVALID_PROXY_DRAIN");
  const backends = new Map(
    Object.entries(config.backends ?? {}).map(([id, address]) => {
      const url = new URL(address);
      if (
        !/^[a-z][a-z0-9-]*$/.test(id) ||
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.pathname !== "/" ||
        url.search ||
        url.hash
      )
        throw Error("INVALID_INTERNAL_PROXY_TARGET");
      return [id, url];
    }),
  );
  const owners = new Map();
  const routes = config.routes
    .map((route) => {
      if (
        !backends.has(route.service) ||
        !/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|ALL)$/.test(route.method)
      )
        throw Error("UNREVIEWED_PROXY_OWNER");
      const key = route.method + " " + route.path;
      if (owners.has(key)) throw Error("REPEATED_PROXY_ROUTE");
      const shape = route.path.replace(/:[^/]+/g, ":parameter");
      for (const prior of owners.values())
        if (
          prior.shape === shape &&
          (prior.method === route.method || prior.method === "ALL" || route.method === "ALL")
        )
          throw Error("AMBIGUOUS_PROXY_ROUTE");
      owners.set(key, { shape, method: route.method });
      return { ...route, match: pattern(route.path) };
    })
    .sort(
      (a, b) =>
        (a.path.match(/:/g)?.length ?? 0) - (b.path.match(/:/g)?.length ?? 0) ||
        b.path.length - a.path.length,
    );
  if (config.realtimeService !== "realtime" || !backends.has(config.realtimeService))
    throw Error("EXPLICIT_REALTIME_OWNER_REQUIRED");
  const target = (service) => backends.get(service);
  const transport = (url) => (url.protocol === "https:" ? httpsRequest : httpRequest);
  const requestId = (request) =>
    typeof request.headers["x-request-id"] === "string" &&
    /^[A-Za-z0-9._:-]{1,64}$/.test(request.headers["x-request-id"])
      ? request.headers["x-request-id"]
      : randomUUID();
  const error = (response, id, status = 503) => {
    if (response.headersSent) {
      response.destroy();
      return;
    }
    const body = JSON.stringify({
      requestId: id,
      code: status === 404 ? "RESOURCE_NOT_FOUND" : "INTERNAL_ERROR",
      message:
        status === 404
          ? "O registro não foi encontrado ou não está mais disponível."
          : "O serviço está temporariamente indisponível. Tente novamente em alguns instantes.",
    });
    response.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "content-length": Buffer.byteLength(body),
      "x-request-id": id,
      "cache-control": "no-store",
    });
    response.end(body);
  };
  const server = createServer((request, response) => {
    const id = requestId(request),
      raw = request.url ?? "";
    if (!raw.startsWith("/") || raw.startsWith("//")) {
      error(response, id, 400);
      return;
    }
    const path = new URL(raw, "http://proxy.invalid").pathname;
    if (/^\/(?:internal|api\/internal)(?:\/|$)/.test(path)) {
      error(response, id, 404);
      return;
    }
    const routingMethod =
      request.method === "OPTIONS" &&
      typeof request.headers["access-control-request-method"] === "string"
        ? request.headers["access-control-request-method"].toUpperCase()
        : request.method;
    const route = path.startsWith("/socket.io/")
      ? { service: config.realtimeService }
      : routes.find(
          (row) =>
            (row.method === routingMethod ||
              row.method === "ALL" ||
              (routingMethod === "HEAD" && row.method === "GET")) &&
            row.match.test(path),
        );
    if (!route) {
      error(response, id, 404);
      return;
    }
    const url = target(route.service);
    const upstream = transport(url)(
      url,
      {
        method: request.method,
        path: raw,
        headers: { ...forwardHeaders(request.headers), "x-request-id": id },
      },
      (reply) => {
        reply.on("error", () => response.destroy());
        try {
          response.writeHead(reply.statusCode ?? 502, forwardResponseHeaders(reply.headers));
          reply.pipe(response);
        } catch {
          // Header serialization can throw after parsing a valid upstream response.
          // Reject that response without exposing its values or terminating the proxy.
          reply.destroy();
          upstream.destroy();
          if (!response.headersSent)
            for (const name of response.getHeaderNames()) response.removeHeader(name);
          error(response, id, 502);
        }
      },
    );
    const deadline = setTimeout(() => {
      upstream.destroy();
      error(response, id);
    }, config.upstreamTimeoutMs);
    response.once("close", () => clearTimeout(deadline));
    upstream.setTimeout(config.upstreamTimeoutMs, () => {
      upstream.destroy();
      error(response, id);
    });
    upstream.on("error", () => error(response, id));
    request.on("aborted", () => upstream.destroy());
    response.on("close", () => {
      if (!response.writableEnded) upstream.destroy();
    });
    request.pipe(upstream);
  });
  const sockets = new Set();
  server.on("upgrade", (request, socket, head) => {
    if (!request.url?.startsWith("/socket.io/")) {
      socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
      return;
    }
    const url = target(config.realtimeService),
      upstream = transport(url)(url, {
        method: request.method,
        path: request.url,
        headers: { ...forwardHeaders(request.headers, true), "x-request-id": requestId(request) },
      });
    sockets.add(socket);
    socket.once("close", () => {
      sockets.delete(socket);
      upstream.destroy();
    });
    upstream.setTimeout(config.upstreamTimeoutMs, () => upstream.destroy());
    upstream.on("upgrade", (reply, peer, peerHead) => {
      upstream.setTimeout(0);
      peer.setTimeout(0);
      socket.setTimeout(0);
      sockets.add(peer);
      peer.once("close", () => sockets.delete(peer));
      const headers = [];
      for (let i = 0; i < reply.rawHeaders.length; i += 2)
        headers.push(reply.rawHeaders[i] + ": " + reply.rawHeaders[i + 1]);
      socket.write(
        `HTTP/1.1 ${reply.statusCode} ${reply.statusMessage}\r\n${headers.join("\r\n")}\r\n\r\n`,
      );
      if (peerHead.length) socket.write(peerHead);
      if (head.length) peer.write(head);
      socket.pipe(peer).pipe(socket);
      socket.once("close", () => peer.destroy());
      peer.once("close", () => socket.destroy());
    });
    upstream.on("response", (reply) => {
      socket.write(
        `HTTP/1.1 ${reply.statusCode ?? 502} ${reply.statusMessage ?? "Bad Gateway"}\r\nConnection: close\r\n`,
      );
      for (const [name, value] of Object.entries(forwardHeaders(reply.headers)))
        if (value !== undefined)
          for (const item of Array.isArray(value) ? value : [value])
            socket.write(`${name}: ${item}\r\n`);
      socket.write("\r\n");
      reply.pipe(socket);
      reply.on("error", () => socket.destroy());
    });
    upstream.on("error", () => socket.destroy());
    upstream.end();
  });
  const connections = new Set();
  server.on("connection", (socket) => {
    connections.add(socket);
    socket.once("close", () => connections.delete(socket));
  });
  let closing;
  return {
    server,
    close: () => {
      if (closing) return closing;
      closing = (async () => {
        for (const socket of sockets) socket.destroy();
        server.closeIdleConnections();
        const deadline = setTimeout(() => {
          for (const socket of connections) socket.destroy();
        }, drainTimeoutMs);
        try {
          await new Promise((resolve, reject) =>
            server.close((error) => (error ? reject(error) : resolve())),
          );
        } finally {
          clearTimeout(deadline);
        }
      })();
      return closing;
    },
  };
}
