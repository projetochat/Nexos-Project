import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { expect, it } from "vitest";
import { ownershipHttpAdmission } from "./ownership-http-admission";
import { OwnershipAdmission } from "../processing/ownership-admission";

// Exercise the HTTP adapter's installed dependencies without adding new packages.
const localRequire = createRequire(__filename);
const adapterRequire = createRequire(localRequire.resolve("@nestjs/platform-express"));
const express: typeof import("express") = adapterRequire("express");
const cors: (options: {
  origin: string;
  credentials: boolean;
}) => import("express").RequestHandler = adapterRequire("cors");

it("rejects only new HTTP work before parsing while preserving CORS and process liveness", async () => {
  const app = express();
  let now = 0,
    parsed = 0,
    handled = 0;
  const admission = new OwnershipAdmission(() => now, 5000, 1000);
  expect(admission.confirm(admission.beginAcquisition())).toBe(true);
  app.use(cors({ origin: "https://client.example.invalid", credentials: true }));
  app.use(ownershipHttpAdmission(() => admission.canStartWork()));
  app.use(
    express.json({
      verify: () => {
        parsed += 1;
      },
    }),
  );
  app.get("/api/health/live", (_request, response) => response.json({ live: true }));
  app.post("/api/work", (_request, response) => {
    handled += 1;
    response.json({ accepted: true });
  });
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const first = await fetch(url + "/api/work", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    expect(first.status).toBe(200);
    await first.body?.cancel();
    expect(handled).toBe(1);
    expect(parsed).toBe(1);
    now = 4000;
    const refused = await fetch(url + "/api/work", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://client.example.invalid",
        "x-request-id": "synthetic-trace",
      },
      body: "invalid JSON must not be parsed",
    });
    expect(refused.status).toBe(503);
    expect(refused.headers.get("access-control-allow-origin")).toBe(
      "https://client.example.invalid",
    );
    expect(refused.headers.get("access-control-allow-credentials")).toBe("true");
    expect(await refused.json()).toMatchObject({
      code: "PROCESSOR_UNAVAILABLE",
      requestId: "synthetic-trace",
    });
    expect(parsed).toBe(1);
    expect(handled).toBe(1);
    const live = await fetch(url + "/api/health/live");
    expect(live.status).toBe(200);
    expect(await live.json()).toEqual({ live: true });
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
