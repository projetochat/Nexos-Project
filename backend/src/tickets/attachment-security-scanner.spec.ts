import { afterEach, describe, expect, it } from "vitest";
import { createServer, type Server, type Socket } from "node:net";
import { ConfigService } from "@nestjs/config";
import { AttachmentSecurityScanner } from "./attachment-security-scanner";
const closers: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});
async function endpoint(onConnection: (socket: Socket) => void, extra = {}) {
  const sockets = new Set<Socket>();
  const server: Server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    onConnection(socket);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  closers.push(
    () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
      }),
  );
  const address = server.address();
  if (!address || typeof address === "string") throw Error("Missing port");
  const scanner = new AttachmentSecurityScanner(
    new ConfigService({
      TRIXUS_ATTACHMENT_SCANNER: "clamd",
      TRIXUS_ATTACHMENT_SCANNER_HOST: "127.0.0.1",
      TRIXUS_ATTACHMENT_SCANNER_PORT: address.port,
      TRIXUS_ATTACHMENT_SCAN_TIMEOUT_MS: 150,
      ...extra,
    }),
  );
  closers.push(() => scanner.onModuleDestroy());
  return scanner;
}
function streamReply(reply: string, observed?: (bytes: Buffer) => void) {
  return (socket: Socket) => {
    let pending = Buffer.alloc(0),
      command = false;
    const chunks: Buffer[] = [];
    socket.on("data", (bytes) => {
      pending = Buffer.concat([pending, bytes]);
      if (!command) {
        const end = pending.indexOf(0);
        if (end < 0) return;
        expect(pending.subarray(0, end).toString()).toBe("zINSTREAM");
        pending = pending.subarray(end + 1);
        command = true;
      }
      while (pending.length >= 4) {
        const size = pending.readUInt32BE();
        if (pending.length < 4 + size) return;
        const chunk = pending.subarray(4, 4 + size);
        pending = pending.subarray(4 + size);
        if (!size) {
          observed?.(Buffer.concat(chunks));
          socket.end(reply + "\0");
          return;
        }
        chunks.push(chunk);
      }
    });
  };
}
describe("AttachmentSecurityScanner fail-closed protocol", () => {
  it("streams every byte with framing before accepting exact CLEAN", async () => {
    const body = Buffer.alloc(180000, 47);
    let received: Buffer | undefined;
    const scanner = await endpoint(streamReply("stream: OK", (value) => (received = value)));
    await expect(scanner.scan(body)).resolves.toBe("CLEAN");
    expect(received).toEqual(body);
  });
  it.each(["stream: Eicar-Test-Signature FOUND", "stream: Heuristics.Limits.Exceeded FOUND"])(
    "blocks %s",
    async (reply) => {
      const scanner = await endpoint(streamReply(reply));
      await expect(scanner.scan(Buffer.from("fixture"))).rejects.toMatchObject({
        scanStatus: "BLOCKED",
      });
    },
  );
  it.each(["stream: ERROR", "OK", "stream: OK extra", "stream: OK\0ambiguous"])(
    "rejects ambiguous reply %s",
    async (reply) => {
      const scanner = await endpoint(streamReply(reply));
      await expect(scanner.scan(Buffer.from("fixture"))).rejects.toMatchObject({
        scanStatus: "NOT_SCANNED",
      });
    },
  );
  it("rejects missing configuration", async () => {
    const scanner = new AttachmentSecurityScanner(
      new ConfigService({ TRIXUS_ATTACHMENT_SCANNER: "disabled" }),
    );
    await expect(scanner.scan(Buffer.from("fixture"))).rejects.toMatchObject({
      scanStatus: "NOT_SCANNED",
    });
  });
  it("rejects an oversized response", async () => {
    const scanner = await endpoint((socket) =>
      socket.on("data", () => socket.write("x".repeat(5000))),
    );
    await expect(scanner.scan(Buffer.from("fixture"))).rejects.toMatchObject({
      scanStatus: "NOT_SCANNED",
    });
  });
  it("rejects early CLEAN before the stream is consumed", async () => {
    const scanner = await endpoint((socket) => socket.end("stream: OK\0"));
    await expect(scanner.scan(Buffer.alloc(8 * 1024 * 1024))).rejects.toMatchObject({
      scanStatus: "NOT_SCANNED",
    });
  });
  it("bounds timeout and concurrency; releases capacity after cancellation", async () => {
    const scanner = await endpoint(() => {}, { TRIXUS_ATTACHMENT_SCAN_CONCURRENCY: 1 });
    const controller = new AbortController();
    const pending = scanner.scan(Buffer.from("fixture"), controller.signal);
    await expect(scanner.scan(Buffer.from("other"))).rejects.toMatchObject({
      scanStatus: "NOT_SCANNED",
    });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ scanStatus: "NOT_SCANNED" });
    await expect(scanner.scan(Buffer.from("retry"))).rejects.toMatchObject({
      scanStatus: "NOT_SCANNED",
    });
  });
  it("shutdown cancels active sockets and refuses new inspections", async () => {
    const scanner = await endpoint(() => {});
    const pending = scanner.scan(Buffer.from("fixture"));
    scanner.onModuleDestroy();
    await expect(pending).rejects.toMatchObject({ scanStatus: "NOT_SCANNED" });
    await expect(scanner.scan(Buffer.from("other"))).rejects.toMatchObject({
      scanStatus: "NOT_SCANNED",
    });
  });
  it("checks engine/database version and INSTREAM capability", async () => {
    const scanner = await endpoint((socket) =>
      socket.once("data", (command) => {
        expect(command.toString()).toBe("zVERSIONCOMMANDS\0");
        socket.end("ClamAV 1.4.3/28171/Mon Nov 2 | COMMANDS: INSTREAM PING\0");
      }),
    );
    await expect(scanner.readiness()).resolves.toMatchObject({ ok: true });
  });
});
