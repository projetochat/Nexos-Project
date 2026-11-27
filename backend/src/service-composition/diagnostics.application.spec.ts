import { afterEach, describe, expect, it } from "vitest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { MODULE_METADATA } from "@nestjs/common/constants";
import { LivenessModule } from "../health/liveness.module";
import { startDiagnosticsApplication } from "./diagnostics.application";

let app: NestExpressApplication | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe("standalone diagnostics composition", () => {
  it("serves the existing liveness contract on an ephemeral loopback port", async () => {
    app = await startDiagnosticsApplication();
    const url = await app.getUrl();
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const response = await fetch(`${url}/api/health/live`);
    expect(response.status).toBe(200);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    const body: unknown = await response.json();
    if (!body || typeof body !== "object" || Array.isArray(body))
      throw new Error("Expected an object liveness response.");
    if (
      !("uptimeSeconds" in body) ||
      typeof body.uptimeSeconds !== "number" ||
      !("timestamp" in body) ||
      typeof body.timestamp !== "string"
    )
      throw new Error("Expected typed liveness fields.");
    expect(Object.keys(body).sort()).toEqual([
      "ok",
      "service",
      "status",
      "timestamp",
      "uptimeSeconds",
    ]);
    expect(body).toMatchObject({ ok: true, service: "trixus-api", status: "alive" });
    expect(Number.isInteger(body.uptimeSeconds)).toBe(true);
    expect(body.uptimeSeconds).toBeGreaterThanOrEqual(0);
    expect(new Date(body.timestamp).toISOString()).toBe(body.timestamp);
  });

  it("does not expose dependency readiness, business routes or login", async () => {
    app = await startDiagnosticsApplication();
    const url = await app.getUrl();
    for (const path of ["/api/health", "/api/health/ready", "/api/tickets", "/api/auth/login"]) {
      expect((await fetch(`${url}${path}`)).status).toBe(404);
    }
  });

  it("has no imported modules or providers that could start workers", () => {
    expect(Reflect.getMetadata(MODULE_METADATA.IMPORTS, LivenessModule) ?? []).toEqual([]);
    expect(Reflect.getMetadata(MODULE_METADATA.PROVIDERS, LivenessModule) ?? []).toEqual([]);
  });

  it.each([-1, 65536, 1.5, Number.NaN])("rejects invalid port %s before starting", async (port) => {
    await expect(startDiagnosticsApplication(port)).rejects.toThrow("Diagnostics port");
  });
});
