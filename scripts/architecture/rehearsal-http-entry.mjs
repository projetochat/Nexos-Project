import { createServer, request, Agent } from "node:http";
import { connect } from "node:net";
import { readFileSync, writeFileSync, lstatSync, realpathSync, existsSync } from "node:fs";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** Bounds fan-out into the disposable Docker TCP transport; does not retry application operations. */
export function createRehearsalHttpEntry(targetPort) {
  if (!Number.isInteger(targetPort) || targetPort < 1024 || targetPort > 65535)
    throw Error("EXPLICIT_LOOPBACK_TARGET_PORT_REQUIRED");
  const agent = new Agent({
    keepAlive: true,
    maxSockets: 4,
    maxTotalSockets: 4,
    maxFreeSockets: 4,
  });
  const sockets = new Set();
  let stopping = false,
    pending = 0,
    websocketCount = 0,
    peakHttpSockets = 0;
  const metrics = () => ({
    maxHttpSockets: 4,
    maxWebSockets: 8,
    httpPending: pending,
    websockets: websocketCount,
    peakHttpSockets,
  });
  const server = createServer((incoming, outgoing) => {
    if (stopping || pending >= 256 || !incoming.url?.startsWith("/")) {
      outgoing.writeHead(503);
      outgoing.end("Local test transport unavailable");
      return;
    }
    pending++;
    let upstreamResponse;
    const fail = (status) => {
      if (outgoing.destroyed) return;
      if (outgoing.headersSent) outgoing.destroy();
      else {
        outgoing.writeHead(status);
        outgoing.end("Local test transport unavailable");
      }
    };
    const upstream = request(
      {
        hostname: "127.0.0.1",
        port: targetPort,
        method: incoming.method,
        path: incoming.url,
        headers: { ...incoming.headers, connection: "keep-alive" },
        agent,
      },
      (response) => {
        upstreamResponse = response;
        outgoing.writeHead(response.statusCode, response.headers);
        response.on("error", () => fail(502));
        response.pipe(outgoing);
      },
    );
    const queueTimeout = setTimeout(() => {
      upstream.destroy();
      fail(503);
    }, 60000);
    upstream.once("socket", () => {
      clearTimeout(queueTimeout);
      peakHttpSockets = Math.max(
        peakHttpSockets,
        Object.values(agent.sockets).reduce((total, group) => total + group.length, 0),
      );
      upstream.setTimeout(120000, () => {
        upstream.destroy();
        fail(504);
      });
    });
    upstream.on("error", () => {
      clearTimeout(queueTimeout);
      fail(502);
    });
    incoming.once("aborted", () => upstream.destroy());
    outgoing.once("close", () => {
      pending--;
      clearTimeout(queueTimeout);
      if (!outgoing.writableFinished) {
        upstreamResponse?.destroy();
        upstream.destroy();
      }
    });
    incoming.pipe(upstream);
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  server.on("upgrade", (incoming, socket, head) => {
    if (stopping || websocketCount >= 8 || !/^\/socket\.io\//.test(incoming.url ?? "")) {
      socket.end("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
      return;
    }
    websocketCount++;
    let cleaned = false;
    const upstream = connect(targetPort, "127.0.0.1", () => {
      let headers = `${incoming.method} ${incoming.url} HTTP/${incoming.httpVersion}\r\n`;
      for (let index = 0; index < incoming.rawHeaders.length; index += 2)
        headers += `${incoming.rawHeaders[index]}: ${incoming.rawHeaders[index + 1]}\r\n`;
      upstream.write(headers + "\r\n");
      if (head.length) upstream.write(head);
      socket.pipe(upstream);
      upstream.pipe(socket);
    });
    sockets.add(upstream);
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      websocketCount--;
      socket.destroy();
      upstream.destroy();
      sockets.delete(upstream);
    };
    for (const current of [socket, upstream]) {
      current.on("error", cleanup);
      current.on("end", cleanup);
      current.on("close", cleanup);
    }
  });
  return {
    server,
    metrics,
    async close() {
      stopping = true;
      for (const socket of sockets) socket.destroy();
      agent.destroy();
      if (server.listening) await new Promise((done) => server.close(done));
    },
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [inputFile, outputFile, portText, ...extra] = process.argv.slice(2);
  const root = resolve(".task-backups");
  if (
    !inputFile ||
    !outputFile ||
    extra.length ||
    ![inputFile, outputFile].every((path) => resolve(path).startsWith(root + sep)) ||
    lstatSync(inputFile).isSymbolicLink() ||
    !realpathSync(inputFile).startsWith(root + sep) ||
    existsSync(outputFile)
  )
    throw Error("NEW_PRIVATE_REHEARSAL_ENTRY_STATE_REQUIRED");
  const state = JSON.parse(readFileSync(inputFile, "utf8"));
  const target = new URL(state.origin);
  if (
    target.hostname !== "127.0.0.1" ||
    target.protocol !== "http:" ||
    !state.networkNone ||
    !state.loopbackOnly ||
    !/^[a-f0-9]{64}$/.test(state.ownerId ?? "") ||
    !/^[a-f0-9]{64}$/.test(state.runnerId ?? "") ||
    !Number.isSafeInteger(state.processId) ||
    !readFileSync(`/proc/${state.processId}/cmdline`, "utf8").includes("rehearsal-tunnel.mjs")
  )
    throw Error("OWNED_LIVE_LOOPBACK_TRANSPORT_REQUIRED");
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw Error("EXPLICIT_LOOPBACK_ENTRY_PORT_REQUIRED");
  const entry = createRehearsalHttpEntry(Number(target.port));
  entry.server.listen(port, "127.0.0.1", () => {
    writeFileSync(
      outputFile,
      JSON.stringify(
        {
          scope: "Bounded local test transport only; no deployment or capacity claim",
          processId: process.pid,
          origin: `http://127.0.0.1:${port}`,
          targetOrigin: state.origin,
          transportState: resolve(inputFile),
          networkNone: true,
          loopbackOnly: true,
          ...entry.metrics(),
        },
        null,
        2,
      ) + "\n",
      { flag: "wx", mode: 0o600 },
    );
    console.log(JSON.stringify({ entryReady: true, port, ...entry.metrics() }));
  });
  for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => void entry.close());
}
