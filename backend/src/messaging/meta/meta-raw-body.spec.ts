import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
const requireDependency = createRequire(
  createRequire(import.meta.url).resolve("@nestjs/platform-express/package.json"),
);
const express = requireDependency("express") as typeof import("express");
import { createHmac } from "node:crypto";
import { captureMetaRawBody } from "./meta-raw-body";
import { verifyMetaSignature } from "./meta-cloud.protocol";
import type { AddressInfo } from "node:net";
describe("Meta raw HTTP body", () => {
  it("verifies the exact bytes preserved by the actual JSON parser", async () => {
    const app = express();
    app.use(express.json({ verify: captureMetaRawBody, limit: "1mb" }));
    app.post("/api/webhooks/meta/test", (req, res) => {
      try {
        verifyMetaSignature(
          (req as typeof req & { rawBody: Buffer }).rawBody,
          req.get("x-hub-signature-256"),
          "synthetic-secret",
        );
        res.json({ ok: req.body.message === "test" });
      } catch {
        res.status(401).json({ ok: false });
      }
    });
    const server = app.listen(0, "127.0.0.1");
    try {
      await new Promise<void>((r) => server.once("listening", r));
      const address = server.address() as AddressInfo;
      const body = '{  "message" : "test"  }',
        signature = "sha256=" + createHmac("sha256", "synthetic-secret").update(body).digest("hex");
      const response = await fetch(`http://127.0.0.1:${address.port}/api/webhooks/meta/test`, {
        method: "POST",
        body,
        headers: { "content-type": "application/json", "x-hub-signature-256": signature },
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true });
      const tampered = await fetch(`http://127.0.0.1:${address.port}/api/webhooks/meta/test`, {
        method: "POST",
        body: JSON.stringify({ message: "test" }),
        headers: { "content-type": "application/json", "x-hub-signature-256": signature },
      });
      expect(tampered.status).toBe(401);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((e) => (e ? reject(e) : resolve())),
      );
    }
  });
  it("does not capture other application bodies and copies the signed bytes", () => {
    const untouched = { originalUrl: "/api/conversations" };
    captureMetaRawBody(untouched as never, null, Buffer.from("{}"));
    expect(untouched).not.toHaveProperty("rawBody");
    const req = { originalUrl: "/api/webhooks/meta/test" } as {
      originalUrl: string;
      rawBody?: Buffer;
    };
    const bytes = Buffer.from("{}");
    captureMetaRawBody(req as never, null, bytes);
    bytes[0] = 0;
    expect(req.rawBody?.toString()).toBe("{}");
    expect(() => captureMetaRawBody(req as never, null, Buffer.alloc(1048577))).toThrow("LIMIT");
  });
});
