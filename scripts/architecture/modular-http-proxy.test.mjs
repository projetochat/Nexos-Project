import test from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import { connect, createServer as createTcpServer } from "node:net";
import { once } from "node:events";
import { createModularProxy, normalizeResponseContentDisposition } from "./modular-http-proxy.mjs";
const rawFetch = (url, options) =>
  new Promise((resolve, reject) => {
    const req = request(url, options, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () =>
        resolve(
          new Response(Buffer.concat(chunks), { status: res.statusCode, headers: res.headers }),
        ),
      );
    });
    req.on("error", reject);
    req.end(options.body);
  });
const listen = async (server) => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${server.address().port}`;
};
test("response header serialization failure returns 502 and keeps proxy alive", async () => {
  const backend = createTcpServer((socket) => {
    socket.once("data", (bytes) => {
      if (bytes.toString().startsWith("GET /api/bad-file ")) {
        // The invalid output header below is injected only by this test server.
        // Node must really reject its serialization inside the proxy boundary.
        socket.end(
          Buffer.concat([
            Buffer.from(
              'HTTP/1.1 200 OK\r\nContent-Length: 8\r\nContent-Disposition: attachment; filename="',
            ),
            Buffer.from("ordinary.pdf", "ascii"),
            Buffer.from('"\r\nConnection: close\r\n\r\nSENTINEL'),
          ]),
        );
      } else socket.end("HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok");
    });
  });
  const address = await listen(backend);
  const proxy = createModularProxy({
    schemaVersion: 1,
    activationApproved: false,
    upstreamTimeoutMs: 500,
    drainTimeoutMs: 80,
    backends: { chat: address, realtime: address },
    realtimeService: "realtime",
    routes: [
      { method: "GET", path: "/api/bad-file", service: "chat" },
      { method: "GET", path: "/api/good", service: "chat" },
    ],
  });
  proxy.server.on("request", (req, res) => {
    if (req.url !== "/api/bad-file") return;
    const writeHead = res.writeHead;
    let inject = true;
    res.writeHead = function (status, headers) {
      if (inject) {
        inject = false;
        headers = { ...headers, "x-invalid-test": "\u0100" };
      }
      return writeHead.call(this, status, headers);
    };
  });
  const url = await listen(proxy.server);
  try {
    const failed = await rawFetch(url + "/api/bad-file", {});
    assert.equal(failed.status, 502);
    assert.equal(failed.headers.get("content-disposition"), null);
    const body = await failed.text();
    assert.equal(body.includes("SENTINEL"), false);
    assert.equal(body.includes("filename"), false);
    const good = await rawFetch(url + "/api/good", {});
    assert.equal(good.status, 200);
    assert.equal(await good.text(), "ok");
  } finally {
    await proxy.close();
    await new Promise((resolve) => backend.close(resolve));
  }
});
async function fixture(run) {
  const requests = [];
  const backend = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    requests.push({ url: req.url, method: req.method, headers: req.headers, body });
    if (req.url.startsWith("/api/slow")) {
      res.writeHead(200);
      res.write("start");
      const timer = setInterval(() => res.write("tick"), 10);
      res.once("close", () => clearInterval(timer));
      return;
    }
    res.writeHead(200, {
      "content-type": "application/json",
      connection: "x-private",
      "x-private": "sentinel",
      "access-control-allow-methods": "POST",
    });
    res.end(JSON.stringify(requests.at(-1)));
  });
  backend.on("upgrade", (req, socket) =>
    socket.end("HTTP/1.1 401 Unauthorized\r\nContent-Length: 6\r\nConnection: close\r\n\r\ndenied"),
  );
  const address = await listen(backend);
  const config = {
    schemaVersion: 1,
    activationApproved: false,
    upstreamTimeoutMs: 500,
    drainTimeoutMs: 80,
    backends: { chat: address, realtime: address },
    realtimeService: "realtime",
    routes: [
      { method: "POST", path: "/api/upload/:id", service: "chat" },
      { method: "GET", path: "/api/slow", service: "chat" },
    ],
  };
  const proxy = createModularProxy(config);
  const url = await listen(proxy.server);
  try {
    await run({ url, proxy, config, requests, backend });
  } finally {
    await proxy.close();
    backend.closeAllConnections();
    await new Promise((resolve) => backend.close(resolve));
  }
}
test("preserves streaming body/path/query/auth, dispatches preflight and excludes private metrics", async () =>
  fixture(async ({ url, requests }) => {
    const body = "synthetic multipart bytes\r\n".repeat(4096);
    const result = await rawFetch(url + "/api/upload/a?x=%2B", {
      method: "POST",
      headers: {
        authorization: "Bearer synthetic",
        "content-type": "multipart/form-data; boundary=fixture",
        connection: "x-private",
        "x-private": "drop",
        "x-request-id": "trace-upload",
      },
      body,
    });
    const got = await result.json();
    assert.equal(got.body, body);
    assert.equal(got.url, "/api/upload/a?x=%2B");
    assert.equal(got.headers.authorization, "Bearer synthetic");
    assert.equal(got.headers["x-request-id"], "trace-upload");
    assert.equal(got.headers["x-private"], undefined);
    assert.equal(result.headers.get("x-private"), null);
    const preflight = await fetch(url + "/api/upload/a", {
      method: "OPTIONS",
      headers: { origin: "https://synthetic.invalid", "access-control-request-method": "POST" },
    });
    assert.equal(preflight.status, 200);
    assert.equal(requests.at(-1).method, "OPTIONS");
    assert.equal((await fetch(url + "/internal/metrics")).status, 404);
    assert.equal((await fetch(url + "/api/internal/metrics")).status, 404);
    assert.equal((await fetch(url + "/api/unmapped")).status, 404);
  }));
test("preserves rejected socket upgrade status/body", async () =>
  fixture(async ({ url }) => {
    const address = new URL(url);
    const socket = connect({ host: "127.0.0.1", port: Number(address.port) });
    await once(socket, "connect");
    socket.write(
      "GET /socket.io/?transport=websocket HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n",
    );
    let text = "";
    socket.on("data", (chunk) => (text += chunk));
    await once(socket, "close");
    assert.match(text, /HTTP\/1.1 401 Unauthorized/);
    assert.match(text, /denied$/);
  }));
test("drains an active continuously streaming HTTP response within its explicit bound", async () =>
  fixture(async ({ url, proxy }) => {
    const response = await fetch(url + "/api/slow");
    assert.equal(response.status, 200);
    const started = performance.now();
    await proxy.close();
    assert.ok(performance.now() - started < 1000);
    await response.body.cancel();
  }));
test("rejects equivalent route patterns and conflicting ALL owners", async () =>
  fixture(async ({ config }) => {
    for (const routes of [
      [
        { method: "GET", path: "/api/:a", service: "chat" },
        { method: "GET", path: "/api/:b", service: "realtime" },
      ],
      [
        { method: "ALL", path: "/api/x", service: "chat" },
        { method: "POST", path: "/api/x", service: "realtime" },
      ],
    ])
      assert.throws(() => createModularProxy({ ...config, routes }), /AMBIGUOUS/);
    assert.throws(
      () => createModularProxy({ ...config, realtimeService: "chat" }),
      /REALTIME_OWNER/,
    );
  }));

test("cancels an upstream websocket handshake when the client/proxy closes", async () =>
  fixture(async ({ url, proxy, backend }) => {
    backend.removeAllListeners("upgrade");
    let upgraded;
    const started = new Promise((done) =>
      backend.once("upgrade", (_req, socket) => {
        upgraded = socket;
        socket.on("end", () => socket.destroy());
        socket.resume();
        done();
      }),
    );
    const client = connect({ host: "127.0.0.1", port: Number(new URL(url).port) });
    client.on("error", () => {});
    await once(client, "connect");
    client.write(
      "GET /socket.io/?transport=websocket HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n",
    );
    await started;
    const closed = once(upgraded, "close");
    await proxy.close();
    await closed;
    assert.equal(upgraded.destroyed, true);
    client.destroy();
  }));

test(
  "preserves real Socket.IO polling, websocket upgrade and binary acknowledgement",
  { timeout: 5000 },
  async () => {
    const { createRequire } = await import("node:module");
    const require = createRequire(import.meta.url);
    const { Server } = require("../../backend/node_modules/socket.io");
    const { io: connectSocket } = await import("socket.io-client");
    const backend = createServer((_req, res) => {
      res.writeHead(404);
      res.end();
    });
    const io = new Server(backend, { path: "/socket.io" });
    io.of("/realtime").on("connection", (socket) =>
      socket.on("echo", (payload, ack) => ack(payload)),
    );
    const backendUrl = await listen(backend);
    const proxy = createModularProxy({
      schemaVersion: 1,
      activationApproved: false,
      upstreamTimeoutMs: 1000,
      drainTimeoutMs: 80,
      backends: { realtime: backendUrl },
      realtimeService: "realtime",
      routes: [{ method: "GET", path: "/api/proof", service: "realtime" }],
    });
    const url = await listen(proxy.server);
    const client = connectSocket(url + "/realtime", {
      path: "/socket.io",
      transports: ["polling", "websocket"],
      reconnection: false,
      autoConnect: false,
    });
    try {
      const ready = new Promise((resolve, reject) => {
        client.once("connect", resolve);
        client.once("connect_error", reject);
      });
      client.connect();
      await ready;
      if (client.io.engine.transport.name !== "websocket") await once(client.io.engine, "upgrade");
      assert.equal(client.io.engine.transport.name, "websocket");
      const bytes = Buffer.from(Array.from({ length: 1024 }, (_, i) => i % 256));
      const response = await client.timeout(1500).emitWithAck("echo", bytes);
      assert.deepEqual(Buffer.from(response), bytes);
      const disconnected = once(client, "disconnect");
      await proxy.close();
      await disconnected;
    } finally {
      client.disconnect();
      await proxy.close();
      await new Promise((resolve) => io.close(resolve));
      if (backend.listening) await new Promise((resolve) => backend.close(resolve));
    }
  },
);

test("normalizes accented and Unicode response filenames without changing valid ASCII or extended headers", () => {
  for (const value of ['attachment; filename="report.pdf"', "inline; filename*=UTF-8''j%C3%A1.pdf"])
    assert.equal(normalizeResponseContentDisposition(value), value);
  assert.equal(
    normalizeResponseContentDisposition('attachment; filename="açao.pdf"'),
    `attachment; filename="acao.pdf"; filename*=UTF-8''a%C3%A7ao.pdf`,
  );
  const encoded = Buffer.from("📄 relatório.pdf", "utf8").toString("latin1");
  assert.equal(
    normalizeResponseContentDisposition(`inline; filename="${encoded}"`),
    `inline; filename="_ relatorio.pdf"; filename*=UTF-8''%F0%9F%93%84%20relat%C3%B3rio.pdf`,
  );
  assert.throws(() => normalizeResponseContentDisposition('attachment; filename="broken'));
  assert.throws(() =>
    normalizeResponseContentDisposition('attachment; filename="bad\r\nInjected: 1"'),
  );
});

test("streams Unicode downloads intact and preserves cookies/cache/range headers and incoming disposition", async () => {
  const payload = Buffer.from([0, 255, 13, 10, 65, 128, 66]);
  let incoming;
  const backend = createTcpServer((socket) =>
    socket.once("data", (bytes) => {
      incoming = bytes.toString("latin1");
      socket.end(
        Buffer.concat([
          Buffer.from(
            `HTTP/1.1 206 Partial Content\r\nContent-Length: ${payload.length}\r\nContent-Type: application/pdf\r\nContent-Disposition: inline; filename="`,
            "ascii",
          ),
          Buffer.from("📄 ação.pdf", "utf8"),
          Buffer.from(
            '"\r\nCache-Control: private, no-store\r\nSet-Cookie: one=1; HttpOnly\r\nSet-Cookie: two=2; SameSite=Strict\r\nContent-Range: bytes 0-6/20\r\nAccept-Ranges: bytes\r\nConnection: close\r\n\r\n',
            "ascii",
          ),
          payload,
        ]),
      );
    }),
  );
  const address = await listen(backend);
  const proxy = createModularProxy({
    schemaVersion: 1,
    activationApproved: false,
    upstreamTimeoutMs: 500,
    drainTimeoutMs: 80,
    backends: { chat: address, realtime: address },
    realtimeService: "realtime",
    routes: [{ method: "GET", path: "/api/unicode-file", service: "chat" }],
  });
  const url = await listen(proxy.server);
  try {
    const result = await new Promise((resolve, reject) => {
      const req = request(
        url + "/api/unicode-file",
        { headers: { "content-disposition": 'attachment; filename="client.txt"' } },
        (res) => {
          const chunks = [];
          res.on("data", (chunk) => chunks.push(chunk));
          res.on("end", () =>
            resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }),
          );
        },
      );
      req.on("error", reject);
      req.end();
    });
    assert.equal(result.status, 206);
    assert.deepEqual(result.body, payload);
    assert.equal(
      result.headers["content-disposition"],
      `inline; filename="_ acao.pdf"; filename*=UTF-8''%F0%9F%93%84%20a%C3%A7%C3%A3o.pdf`,
    );
    assert.equal(result.headers["cache-control"], "private, no-store");
    assert.deepEqual(result.headers["set-cookie"], ["one=1; HttpOnly", "two=2; SameSite=Strict"]);
    assert.equal(result.headers["content-range"], "bytes 0-6/20");
    assert.equal(result.headers["accept-ranges"], "bytes");
    assert.ok(incoming.includes('content-disposition: attachment; filename="client.txt"'));
  } finally {
    await proxy.close();
    await new Promise((resolve) => backend.close(resolve));
  }
});
