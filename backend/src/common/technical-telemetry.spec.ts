import { describe, expect, it } from "vitest";
import {
  currentCorrelationId,
  operationalRoute,
  processingLogMetadata,
  TechnicalTelemetry,
  withCorrelation,
} from "./technical-telemetry";

describe("technical telemetry without business data", () => {
  it("isolates concurrent and nested contexts and restores after failure", async () => {
    const work = (id: string) =>
      withCorrelation(id, async () => {
        await new Promise((resolve) => setTimeout(resolve, 1));
        expect(currentCorrelationId()).toBe(id);
        expect(() =>
          withCorrelation("nested", () => {
            throw Error("synthetic");
          }),
        ).toThrow();
        expect(currentCorrelationId()).toBe(id);
      });
    await Promise.all([work("request-a"), work("request-b")]);
    expect(currentCorrelationId()).toBeUndefined();
  });
  it("uses route templates, rejects unsafe strings and bounds series storage", () => {
    expect(operationalRoute({})).toBe("__unmatched__");
    const telemetry = new TechnicalTelemetry();
    for (let i = 0; i < 5000; i++) telemetry.observe("GET", "/fixed-" + i, 200, 10);
    telemetry.observe("bad\nmethod", "/secret|email\nlabel", 200, 10);
    const output = telemetry.prometheus();
    expect(output).not.toContain("secret");
    expect(output).not.toContain("email");
    expect(output.match(/trixus_http_duration_ms_count\{/g)).toHaveLength(257);
    expect(output).not.toContain("trixus_event_loop_p99_ms ");
    expect(output).toContain("trixus_event_loop_collection_active 0");
    telemetry.close();
    telemetry.close();
  });
  it("exports cumulative buckets and ignores invalid samples", () => {
    const telemetry = new TechnicalTelemetry();
    for (const value of [5, 10, 11, -1, Infinity, NaN])
      telemetry.observe("GET", "/messages/:id", 200, value);
    const output = telemetry.prometheus();
    expect(output).toContain('le="5"} 1');
    expect(output).toContain('le="10"} 2');
    expect(output).toContain('le="+Inf"} 3');
    expect(output).toContain('status="2xx"} 26');
  });
});

it("keeps technical queue correlation/counters and suppresses provider errors and job result data", () => {
  const value = withCorrelation("trace-safe", () =>
    processingLogMetadata({
      event: "messaging.outbound.worker_completed",
      attempt: 2,
      retryable: false,
      tenantId: "tenant-private",
      messageId: "message-private",
      conversationId: "contact-private",
      error: "Bearer synthetic-secret user@example.invalid",
      result: { text: "private message", phone: "5511999999999" },
      progress: { recipient: "private" },
    }),
  );
  expect(value).toEqual({
    event: "messaging.outbound.worker_completed",
    attempt: 2,
    retryable: false,
    errorClass: "ProcessingError",
    correlationId: "trace-safe",
  });
  expect(JSON.stringify(value)).not.toMatch(/private|secret|example|551199/);
});
it("prefers valid persisted listener correlation over an unrelated async context", () => {
  expect(
    withCorrelation("other-job", () =>
      processingLogMetadata({
        event: "messaging.outbound.worker_failed",
        correlationId: "correct-job",
        attempts: 5,
        retryExhausted: true,
      }),
    ),
  ).toEqual({
    event: "messaging.outbound.worker_failed",
    attempts: 5,
    retryExhausted: true,
    correlationId: "correct-job",
  });
});
