import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { ownershipHttpAdmission } from "./ownership-http-admission";

function invoke(
  callback: (() => boolean) | undefined,
  method = "POST",
  path = "/api/messages",
  originalUrl = path,
  headers: Request["headers"] = {},
) {
  const json = vi.fn();
  const response = { status: vi.fn(() => ({ json })) };
  const next = vi.fn();
  ownershipHttpAdmission(callback)(
    { method, path, originalUrl, headers } as Request,
    response as unknown as Response,
    next as NextFunction,
  );
  return { json, status: response.status, next };
}

describe("ownership HTTP admission", () => {
  it("preserves legacy behavior without an ownership callback", () => {
    const result = invoke(undefined);
    expect(result.next).toHaveBeenCalledOnce();
    expect(result.status).not.toHaveBeenCalled();
  });

  it("allows work only while the callback confirms admission", () => {
    let admitted = true;
    const callback = () => admitted;
    expect(invoke(callback).next).toHaveBeenCalledOnce();
    admitted = false;
    const result = invoke(callback);
    expect(result.next).not.toHaveBeenCalled();
    expect(result.status).toHaveBeenCalledWith(503);
    expect(result.json).toHaveBeenCalledWith({
      code: "PROCESSOR_UNAVAILABLE",
      message: "O serviço está temporariamente indisponível. Tente novamente em alguns instantes.",
    });
  });

  it("fails closed on callback errors without exposing their details", () => {
    const result = invoke(() => {
      throw Error("private token database URL");
    });
    expect(result.next).not.toHaveBeenCalled();
    expect(result.status).toHaveBeenCalledWith(503);
    expect(JSON.stringify(result.json.mock.calls)).not.toMatch(/private|token|database/);
  });

  it("returns only a valid correlation id without copying other headers", () => {
    const result = invoke(() => false, "POST", "/api/messages", "/api/messages", {
      "x-request-id": "trace.safe-1:2",
      authorization: "Bearer private-token",
      cookie: "private-cookie",
    });
    expect(result.json.mock.calls[0][0].requestId).toBe("trace.safe-1:2");
    expect(JSON.stringify(result.json.mock.calls)).not.toMatch(/private|Bearer|cookie/);
  });

  it.each(["unsafe\nvalue", "a".repeat(65), ["trace-a", "trace-b"]])(
    "does not reflect an invalid request id (%s)",
    (id) => {
      const result = invoke(() => false, "POST", "/api/messages", "/api/messages", {
        "x-request-id": id,
      });
      expect(result.json.mock.calls[0][0]).not.toHaveProperty("requestId");
    },
  );

  it.each([undefined, null, 1, "true", {}, Promise.resolve(true)])(
    "rejects invalid callback results (%s)",
    (value) => {
      const result = invoke((() => value) as unknown as () => boolean);
      expect(result.next).not.toHaveBeenCalled();
      expect(result.status).toHaveBeenCalledWith(503);
    },
  );

  it("permits exact GET liveness independently of callback or query parameters", () => {
    const callback = vi.fn(() => false);
    const result = invoke(callback, "GET", "/api/health/live", "/api/health/live?probe=1");
    expect(result.next).toHaveBeenCalledOnce();
    expect(callback).not.toHaveBeenCalled();
    expect(result.status).not.toHaveBeenCalled();
  });

  it.each([
    ["GET", "/api/health/ready"],
    ["GET", "/api/contacts"],
    ["GET", "/internal/metrics"],
    ["POST", "/api/health/live"],
    ["HEAD", "/api/health/live"],
    ["GET", "/api/health/live/"],
    ["GET", "/api/health/live/extra"],
    ["GET", "/api/health/live?not-a-path"],
    ["GET", "/api/HEALTH/live"],
  ])("does not bypass admission for %s %s", (method, path) => {
    const result = invoke(() => false, method, path);
    expect(result.next).not.toHaveBeenCalled();
    expect(result.status).toHaveBeenCalledWith(503);
  });
});
