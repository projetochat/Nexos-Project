import { timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { technicalTelemetry } from "./technical-telemetry";

/** Internal opt-in endpoint. The modular proxy must not forward /internal/metrics. */
export function metricsExporter(
  token: string,
  readiness?: () => Promise<{ status: string; checks: Record<string, string> }>,
) {
  if (!/^[a-f0-9]{64,128}$/.test(token)) throw Error("EXPLICIT_PRIVATE_METRICS_TOKEN_REQUIRED");
  const expected = Buffer.from("Bearer " + token);
  return async (request: Request, response: Response) => {
    const supplied = Buffer.from(request.header("authorization") ?? "");
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      response.status(404).end();
      return;
    }
    response.setHeader("content-type", "text/plain; version=0.0.4; charset=utf-8");
    response.setHeader("cache-control", "no-store");
    let dependencies = "";
    if (readiness) {
      try {
        const state = await readiness();
        dependencies =
          `# TYPE trixus_service_ready gauge\ntrixus_service_ready ${state.status === "ok" ? 1 : 0}\n# TYPE trixus_dependency_ready gauge\n` +
          Object.entries(state.checks)
            .filter(([name]) => /^[a-z][a-z0-9_]{0,31}$/.test(name))
            .map(
              ([name, value]) =>
                `trixus_dependency_ready{dependency=${JSON.stringify(name)}} ${value === "ok" ? 1 : 0}`,
            )
            .join("\n") +
          "\n";
      } catch {
        dependencies = "trixus_service_ready 0\n";
      }
    }
    response.end(technicalTelemetry.prometheus() + dependencies);
  };
}
