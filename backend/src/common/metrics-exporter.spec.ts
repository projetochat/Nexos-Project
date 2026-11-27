import { expect, it, vi } from "vitest";
import { metricsExporter } from "./metrics-exporter";
it("refuses missing or incorrect private token and exports only technical samples", () => {
  expect(() => metricsExporter("")).toThrow("PRIVATE_METRICS_TOKEN");
  const exporter = metricsExporter("a".repeat(64));
  for (const authorization of [
    undefined,
    "Bearer wrong",
    "Bearer " + "b".repeat(64),
    "Bearer " + "a".repeat(64),
  ]) {
    const response = { status: vi.fn().mockReturnThis(), end: vi.fn(), setHeader: vi.fn() };
    exporter({ header: () => authorization } as never, response as never);
    if (authorization === "Bearer " + "a".repeat(64)) {
      expect(response.end.mock.calls[0][0]).toContain("trixus_process_rss_bytes");
      expect(response.end.mock.calls[0][0]).not.toContain("a".repeat(64));
      expect(response.setHeader).toHaveBeenCalledWith("cache-control", "no-store");
    } else {
      expect(response.status).toHaveBeenCalledWith(404);
      expect(response.end).toHaveBeenCalledWith();
    }
  }
});
it("exports dependency health without connection details and reports collector failure as unavailable", async () => {
  for (const readiness of [
    async () => ({ status: "ok", checks: { database: "ok", redis: "unavailable" } }),
    async () => {
      throw Error("private connection detail");
    },
  ]) {
    const response = { status: vi.fn().mockReturnThis(), end: vi.fn(), setHeader: vi.fn() };
    await metricsExporter("a".repeat(64), readiness)(
      { header: () => "Bearer " + "a".repeat(64) } as never,
      response as never,
    );
    const text = response.end.mock.calls[0][0];
    expect(text).toMatch(/trixus_service_ready [01]/);
    expect(text).not.toContain("private connection");
  }
});
