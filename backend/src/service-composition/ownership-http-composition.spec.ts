import type { Type } from "@nestjs/common";
import type { Request, Response, NextFunction, RequestHandler } from "express";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ create: vi.fn(), owned: vi.fn(), start: vi.fn() }));
vi.mock("@nestjs/core", async (original) => ({
  ...(await original<typeof import("@nestjs/core")>()),
  NestFactory: { create: state.create },
}));
vi.mock("../processing/start-owned-processor", () => ({ startOwnedProcessor: state.owned }));
vi.mock("./http-application", async (original) => ({
  ...(await original<typeof import("./http-application")>()),
  startServiceApplication: state.start,
}));
import { createServiceApplication } from "./http-application";
import { startOwnedServiceApplication } from "./owned-http-application";

beforeEach(() => {
  vi.stubEnv("TRIXUS_TECHNICAL_METRICS_ENABLED", "false");
  vi.stubEnv("TRIXUS_READINESS_PROBES", undefined);
  vi.stubEnv("TRIXUS_SERVICE_NAME", undefined);
  vi.stubEnv("FRONTEND_ORIGIN", "https://app.example.invalid");
  state.create.mockReset();
  state.owned.mockReset();
  state.start.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("ownership HTTP composition", () => {
  it("registers existing CORS before admission and admission before all body parsers", async () => {
    const steps: string[] = [];
    const use = vi.fn((_middleware: RequestHandler) => steps.push("use"));
    const cors = vi.fn(
      (_options: {
        credentials: boolean;
        origin: (origin: string, callback: (error: Error | null, allowed: boolean) => void) => void;
      }) => steps.push("cors"),
    );
    const app = {
      get: vi.fn(),
      use,
      enableCors: cors,
      useBodyParser: vi.fn(() => steps.push("parser")),
      useGlobalPipes: vi.fn(),
      useGlobalFilters: vi.fn(),
      setGlobalPrefix: vi.fn(),
    };
    state.create.mockResolvedValue(app);
    class DomainModule {}
    await createServiceApplication(DomainModule, {
      ownershipAdmission: () => false,
      urlencoded: true,
    });
    const admissionIndex = steps.lastIndexOf("use");
    expect(steps.indexOf("cors")).toBeLessThan(admissionIndex);
    expect(admissionIndex).toBeLessThan(steps.indexOf("parser"));
    expect(app.useBodyParser).toHaveBeenCalledTimes(2);
    const next = vi.fn();
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    use.mock.calls.at(-1)![0](
      { method: "POST", path: "/api/messages", headers: {} } as Request,
      { status } as unknown as Response,
      next as NextFunction,
    );
    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(503);
    const options = cors.mock.calls[0][0];
    expect(options.credentials).toBe(true);
    const accepted = vi.fn();
    const rejected = vi.fn();
    options.origin("https://app.example.invalid", accepted);
    options.origin("https://unexpected.example.invalid", rejected);
    expect(accepted).toHaveBeenCalledWith(null, true);
    expect(rejected).toHaveBeenCalledWith(expect.any(Error), false);
  });

  it.each([
    "identity",
    "control",
    "directory",
    "telemetry",
    "subscriptions",
    "tickets",
    "campaigns",
    "evolution-ingress",
    "realtime",
    "tasks",
    "login-metrics-collector",
  ])("wires %s to the actual ownership gate, overriding a caller bypass", async (service) => {
    let allowed = true;
    const admission = { canStartWork: vi.fn(() => allowed) };
    const app = { close: vi.fn() };
    state.start.mockResolvedValue(app);
    state.owned.mockImplementation(async (_lanes, boot) => ({
      app: await boot(admission),
      admission,
    }));
    class DomainModule {}
    await expect(
      startOwnedServiceApplication(
        service,
        DomainModule as Type<unknown>,
        0,
        service === "identity" ? "issuer" : "verifier",
        { ownershipAdmission: () => true },
      ),
    ).resolves.toBe(app);
    expect(state.owned.mock.calls[0][0]).toEqual([`${service}.request-work`]);
    const options = state.start.mock.calls[0][3];
    expect(options.managedShutdown).toBe(true);
    expect(options.ownershipAdmission()).toBe(true);
    allowed = false;
    expect(options.ownershipAdmission()).toBe(false);
    expect(admission.canStartWork).toHaveBeenCalledTimes(2);
  });

  it("keeps the direct Chat entry wired to ownership admission", () => {
    const source = readFileSync(resolve(__dirname, "chat.main.ts"), "utf8");
    expect(source).toMatch(/startOwnedProcessor\(\["chat\.request-work"\],\s*\(admission\)\s*=>/);
    expect(source).toContain("ownershipAdmission: () => admission.canStartWork()");
  });
});
