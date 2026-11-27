import { afterEach, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { Logger } from "@nestjs/common";
import { requestObservability } from "./request-observability.middleware";
import { currentCorrelationId } from "./technical-telemetry";

afterEach(() => vi.restoreAllMocks());
it("logs a matched route template without concrete URL/query or credentials and preserves async correlation", async () => {
  const output = vi.spyOn(Logger.prototype, "log").mockImplementation(() => undefined);
  const headers: Record<string, string> = {};
  const request = {
    headers,
    header: () => "synthetic-request",
    method: "GET",
    path: "/messages/private-identifier",
    originalUrl: "/messages/private-identifier?token=synthetic-secret",
    route: undefined as { path: string } | undefined,
  };
  const response = Object.assign(new EventEmitter(), { statusCode: 200, setHeader: vi.fn() });
  let pending: Promise<void> | undefined;
  requestObservability(request as never, response as never, () => {
    pending = Promise.resolve().then(() => {
      expect(currentCorrelationId()).toBe("synthetic-request");
    });
  });
  request.route = { path: "/messages/:id" };
  await pending;
  response.emit("finish");
  const text = JSON.stringify(output.mock.calls);
  expect(text).toContain("/messages/:id");
  expect(text).not.toContain("private-identifier");
  expect(text).not.toContain("synthetic-secret");
  expect(response.setHeader).toHaveBeenCalledWith("x-request-id", "synthetic-request");
  expect(currentCorrelationId()).toBeUndefined();
});
