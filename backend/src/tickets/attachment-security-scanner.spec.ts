import { afterEach, describe, expect, it } from "vitest";
import { createServer, type Server, type Socket } from "node:net";
import { ConfigService } from "@nestjs/config";
import { AttachmentSecurityScanner } from "./attachment-security-scanner";
const closers: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});
async function endpoint(onConnection: (socket: Socket) => void, extra = {}, versionReply?: string) {
  const sockets = new Set<Socket>();
  const server: Server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.once("data", (first) => {
      if (first.toString() === "zVERSIONCOMMANDS\0") {
        const stamp = new Date().toUTCString().replace(",", "").replace(/ GMT$/, "").split(" ");
        const date = `${stamp[0]} ${stamp[2]} ${Number(stamp[1])} ${stamp[4]} ${stamp[3]}`;
        socket.end((versionReply ?? `ClamAV 1.5.4/28207/${date}| COMMANDS: INSTREAM PING`) + "\0");
      } else {
        onConnection(socket);
        socket.emit("data", first);
      }
    });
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
function streamReply(
  reply: string | ((bytes: Buffer, socket: Socket) => string | undefined),
  observed?: (bytes: Buffer) => void,
) {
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
          const result = typeof reply === "function" ? reply(Buffer.concat(chunks), socket) : reply;
          if (result !== undefined) socket.end(result + "\0");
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
  it("checks fresh signatures and a complete clean stream", async () => {
    const scanner = await endpoint(streamReply("stream: OK"));
    await expect(scanner.readiness()).resolves.toMatchObject({ ok: true });
  });
  it.each([
    "PONG",
    "ClamAV 1.5.4/28207/Thu Dec 10 06:00:00 2020| COMMANDS: INSTREAM",
    "ClamAV 1.5.4/28207/missing date| COMMANDS: INSTREAM",
    "ClamAV 1.5.4/28207/Thu Dec 10 06:00:00 2099| COMMANDS: INSTREAM",
  ])(
    "refuses stale, malformed or future version %s for readiness AND file admission",
    async (version) => {
      let streamed = false;
      const scanner = await endpoint(
        streamReply("stream: OK", () => {
          streamed = true;
        }),
        {},
        version,
      );
      await expect(scanner.readiness()).resolves.toEqual({ ok: false });
      await expect(scanner.scan(Buffer.from("fixture"))).rejects.toMatchObject({
        scanStatus: "NOT_SCANNED",
      });
      expect(streamed).toBe(false);
    },
  );
  it("refuses readiness when the actual INSTREAM probe fails", async () => {
    const scanner = await endpoint(streamReply("stream: ERROR"));
    await expect(scanner.readiness()).resolves.toMatchObject({ ok: false });
  });
  it("does not allow invalid freshness configuration to disable protection", async () => {
    const scanner = await endpoint(streamReply("stream: OK"), {
      TRIXUS_ATTACHMENT_SIGNATURE_MAX_AGE_HOURS: 0,
    });
    await expect(scanner.scan(Buffer.from("fixture"))).rejects.toMatchObject({
      scanStatus: "NOT_SCANNED",
    });
  });
  it("keeps health distinct from two busy user scans and preserves the business limit", async () => {
    const held: Socket[] = [];
    const scanner = await endpoint(
      streamReply((body, socket) => {
        if (body.toString() === "business") {
          held.push(socket);
          return undefined;
        }
        return "stream: OK";
      }),
      { TRIXUS_ATTACHMENT_SCAN_CONCURRENCY: 2, TRIXUS_ATTACHMENT_SCAN_TIMEOUT_MS: 1000 },
    );
    const a = scanner.scan(Buffer.from("business")),
      b = scanner.scan(Buffer.from("business"));
    const failureA = expect(a).rejects.toMatchObject({ scanStatus: "NOT_SCANNED" }),
      failureB = expect(b).rejects.toMatchObject({ scanStatus: "NOT_SCANNED" });
    for (let i = 0; i < 100 && held.length < 2; i++) await new Promise((r) => setTimeout(r, 2));
    expect(held).toHaveLength(2);
    await expect(scanner.readiness()).resolves.toMatchObject({ ok: true });
    await expect(scanner.scan(Buffer.from("third"))).rejects.toMatchObject({
      scanStatus: "NOT_SCANNED",
    });
    scanner.onModuleDestroy();
    await failureA;
    await failureB;
  });
  it("coalesces concurrent health probes without caching a previous clean stream", async () => {
    let count = 0;
    const held: Socket[] = [];
    const scanner = await endpoint(
      streamReply((_body, socket) => {
        count++;
        held.push(socket);
        return undefined;
      }),
    );
    const probes = Array.from({ length: 10 }, () => scanner.readiness());
    for (let i = 0; i < 100 && held.length < 1; i++) await new Promise((r) => setTimeout(r, 1));
    expect(count).toBe(1);
    held[0].end("stream: OK\0");
    expect((await Promise.all(probes)).every((x) => x.ok)).toBe(true);
    const later = scanner.readiness();
    for (let i = 0; i < 100 && held.length < 2; i++) await new Promise((r) => setTimeout(r, 1));
    expect(count).toBe(2);
    held[1].end("stream: ERROR\0");
    await expect(later).resolves.toMatchObject({ ok: false });
  });
  it("shutdown settles a pending health probe as unavailable", async () => {
    let probing = false;
    const scanner = await endpoint(
      streamReply(() => {
        probing = true;
        return undefined;
      }),
    );
    const pending = scanner.readiness();
    for (let i = 0; i < 100 && !probing; i++) await new Promise((r) => setTimeout(r, 1));
    expect(probing).toBe(true);
    scanner.onModuleDestroy();
    await expect(pending).resolves.toEqual({ ok: false });
    await expect(scanner.readiness()).resolves.toEqual({ ok: false });
  });
});
