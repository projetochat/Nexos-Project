import { createServer, request } from "node:http";
import { connect } from "node:net";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createModularProxy } from "./modular-http-proxy.mjs";

const store = process.env.TRIXUS_UI_STORE;
const hostId = process.env.TRIXUS_UI_HOST_BUNDLE_ID;
if (
  Object.keys(process.env).some((key) =>
    /DATABASE_URL|PRIVATE_KEY|(?:^|_)SECRET|PASSWORD|ENCRYPTION_KEY/.test(key),
  )
)
  throw Error("PRESENTATION_PRIVATE_ENV_REFUSED");
if (!store || !/^[a-f0-9]{64}$/.test(hostId ?? "")) throw Error("EXPLICIT_REHEARSAL_UI_REQUIRED");
const selected = JSON.parse(readFileSync(resolve(store, "active.json")));
if (selected.host.bundleId !== hostId) throw Error("REHEARSAL_HOST_SELECTION_MISMATCH");
const routes = JSON.parse(readFileSync("/app/modular-proxy-config.json"));
if (routes.activationApproved !== false || routes.routes.length !== 394)
  throw Error("REVIEWED_LOCAL_ROUTE_MAP_REQUIRED");
const child = spawn(process.execPath, [resolve(store, "server-host", hostId, "entry.js")], {
  env: {
    PATH: "/usr/bin:/bin",
    NODE_ENV: "production",
    HOST: "127.0.0.1",
    PORT: "3903",
    TRIXUS_UI_STORE: store,
    TRIXUS_PUBLIC_CONFIG_FILE: "/app/public-config.json",
  },
  stdio: ["ignore", "inherit", "inherit"],
});
let stopping = false,
  proxy,
  gateway;
const sockets = new Set();
let childExited;
const childDone = new Promise((resolve) => {
  child.once("exit", (code, signal) => {
    childExited = { code, signal };
    resolve();
    if (!stopping) {
      process.exitCode = 1;
      void stop();
    }
  });
  child.once("error", () => {
    childExited = { code: 1, signal: null };
    resolve();
    process.exitCode = 1;
    void stop();
  });
});
async function stop() {
  if (stopping) return;
  stopping = true;
  for (const socket of sockets) socket.destroy();
  gateway?.closeAllConnections();
  gateway?.close();
  await proxy?.close();
  if (!childExited) child.kill("SIGTERM");
  const timeout = setTimeout(() => child.kill("SIGKILL"), 10000);
  await childDone;
  clearTimeout(timeout);
}
for (const signal of ["SIGTERM", "SIGINT"])
  process.once(
    signal,
    () =>
      void stop().catch(() => {
        process.exitCode = 1;
      }),
  );
try {
  let ready = false;
  for (let attempt = 0; attempt < 100 && !stopping; attempt++) {
    try {
      const response = await fetch("http://127.0.0.1:3903/login", {
        signal: AbortSignal.timeout(2000),
      });
      if (
        response.ok &&
        response.headers.get("x-trixus-bundle-id") === hostId &&
        response.headers.get("x-trixus-ui-snapshot")
      ) {
        ready = true;
        break;
      }
    } catch {
      /* Readiness remains false until the real document and its pinned dependencies validate. */
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (!ready || stopping) throw Error("REHEARSAL_FRONTEND_NOT_READY");
  proxy = createModularProxy(routes);
  await new Promise((resolve) => proxy.server.listen(3901, "127.0.0.1", resolve));
  gateway = createServer((incoming, outgoing) => {
    const port = /^\/(?:api(?:\/|$)|socket\.io(?:\/|\?|$))/.test(incoming.url) ? 3901 : 3903;
    const upstream = request(
      {
        host: "127.0.0.1",
        port,
        path: incoming.url,
        method: incoming.method,
        headers: incoming.headers,
      },
      (response) => {
        outgoing.writeHead(response.statusCode, response.headers);
        response.pipe(outgoing);
      },
    );
    upstream.on("error", () => {
      if (!outgoing.headersSent) outgoing.writeHead(503);
      outgoing.end("Local rehearsal upstream unavailable");
    });
    incoming.on("aborted", () => upstream.destroy());
    outgoing.on("close", () => upstream.destroy());
    incoming.pipe(upstream);
  });
  gateway.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  gateway.on("upgrade", (incoming, socket, head) => {
    if (!/^\/socket\.io\//.test(incoming.url)) {
      socket.end("HTTP/1.1 404 Not Found\r\n\r\n");
      return;
    }
    const upstream = connect(3901, "127.0.0.1", () => {
      upstream.write(
        `${incoming.method} ${incoming.url} HTTP/${incoming.httpVersion}\r\n` +
          Object.entries(incoming.headers)
            .map(([name, value]) => `${name}: ${value}\r\n`)
            .join("") +
          "\r\n",
      );
      if (head.length) upstream.write(head);
      socket.pipe(upstream);
      upstream.pipe(socket);
    });
    sockets.add(upstream);
    for (const current of [socket, upstream]) {
      current.on("error", () => {
        socket.destroy();
        upstream.destroy();
      });
      current.on("close", () => {
        sockets.delete(current);
        socket.destroy();
        upstream.destroy();
      });
    }
  });
  await new Promise((resolve) => gateway.listen(3900, "127.0.0.1", resolve));
  console.log(
    JSON.stringify({
      presentationReady: true,
      hostBundleId: hostId,
      routes: 394,
      scope: "owned-local-rehearsal",
      databaseCredentialsPresent: false,
    }),
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
  await stop();
}
