import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { monitorEventLoopDelay } from "node:perf_hooks";

const context = new AsyncLocalStorage<Readonly<{ correlationId: string }>>();
const identifier = /^[A-Za-z0-9._:-]{1,64}$/;
export function correlationId(value?: unknown) {
  return typeof value === "string" && identifier.test(value) ? value : randomUUID();
}
export function withCorrelation<T>(value: unknown, work: () => T): T {
  return context.run(Object.freeze({ correlationId: correlationId(value) }), work);
}
export function currentCorrelationId() {
  return context.getStore()?.correlationId;
}
export function correlationMetadata(value?: unknown): { correlationId?: string } {
  if (arguments.length === 0) value = currentCorrelationId();
  return typeof value === "string" && identifier.test(value) ? { correlationId: value } : {};
}
/** Technical queue logs never serialize job results, provider text, payloads or business identifiers. */
export function processingLogMetadata(payload: Record<string, unknown>) {
  const safe: Record<string, unknown> = {
    event:
      typeof payload.event === "string" &&
      /^(?:messaging\.outbound|outbox\.messaging_outbound)\.[a-z_]{1,80}$/.test(payload.event)
        ? payload.event
        : "processing.event",
  };
  for (const key of [
    "attempt",
    "attempts",
    "maxAttempts",
    "safelyRequeued",
    "blockedAsAmbiguous",
    "progress",
  ])
    if (
      typeof payload[key] === "number" &&
      Number.isFinite(payload[key]) &&
      (payload[key] as number) >= 0
    )
      safe[key] = payload[key];
  for (const key of ["retryable", "retryExhausted"])
    if (typeof payload[key] === "boolean") safe[key] = payload[key];
  if (payload.error !== undefined) safe.errorClass = "ProcessingError";
  if (
    typeof payload.result === "string" &&
    ["error", "stalled", "completed"].includes(payload.result)
  )
    safe.result = payload.result;
  return {
    ...safe,
    ...(Object.hasOwn(payload, "correlationId")
      ? correlationMetadata(payload.correlationId)
      : correlationMetadata()),
  };
}
/** Route templates only. Never use URL, path, query, account, message or tenant as labels. */
export function operationalRoute(request: { route?: { path?: unknown } }) {
  const path = request.route?.path;
  return typeof path === "string" && path.length <= 160 && /^\/[A-Za-z0-9_/:.*?{}()-]*$/.test(path)
    ? path
    : "__unmatched__";
}

export class TechnicalTelemetry {
  // Fixed cumulative buckets; bounded route cardinality, no unbounded sample buffer.
  private readonly buckets = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, Infinity];
  private readonly observations = new Map<
    string,
    { count: number; sum: number; buckets: number[] }
  >();
  private readonly loop = monitorEventLoopDelay({ resolution: 20 });
  private started = false;
  private readonly events = new Map<string, number>();
  event(name: "realtime_session_blocked" | "realtime_connection_rejected") {
    this.events.set(name, (this.events.get(name) ?? 0) + 1);
  }
  onModuleInit() {
    this.start();
  }
  onModuleDestroy() {
    this.close();
  }
  start() {
    if (!this.started) {
      this.loop.enable();
      this.started = true;
    }
  }
  close() {
    this.loop.disable();
    this.started = false;
  }
  observe(method: string, route: string, status: number, durationMs: number) {
    if (!Number.isFinite(durationMs) || durationMs < 0) return;
    const verb = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(method) ? method : "OTHER";
    const code =
      Number.isInteger(status) && status >= 100 && status <= 599
        ? Math.floor(status / 100) + "xx"
        : "other";
    const template = operationalRoute({ route: { path: route } });
    let key = `${verb}|${template}|${code}`;
    if (!this.observations.has(key) && this.observations.size >= 256)
      key = "OTHER|__overflow__|other";
    const row = this.observations.get(key) ?? {
      count: 0,
      sum: 0,
      buckets: this.buckets.map(() => 0),
    };
    row.count++;
    row.sum += durationMs;
    this.buckets.forEach((bound, index) => {
      if (durationMs <= bound) row.buckets[index]++;
    });
    this.observations.set(key, row);
  }
  prometheus() {
    const lines = ["# TYPE trixus_http_duration_ms histogram"];
    for (const [key, row] of this.observations) {
      const [method, route, status] = key.split("|");
      const labels = `method=${JSON.stringify(method)},route=${JSON.stringify(route)},status=${JSON.stringify(status)}`;
      this.buckets.forEach((bound, index) =>
        lines.push(
          `trixus_http_duration_ms_bucket{${labels},le="${bound === Infinity ? "+Inf" : bound}"} ${row.buckets[index]}`,
        ),
      );
      lines.push(
        `trixus_http_duration_ms_count{${labels}} ${row.count}`,
        `trixus_http_duration_ms_sum{${labels}} ${row.sum}`,
      );
    }
    for (const [name, count] of this.events)
      lines.push(`# TYPE trixus_${name}_total counter`, `trixus_${name}_total ${count}`);
    const usage = process.cpuUsage();
    lines.push(
      "# TYPE trixus_process_rss_bytes gauge",
      `trixus_process_rss_bytes ${process.memoryUsage().rss}`,
      "# TYPE trixus_process_cpu_seconds counter",
      `trixus_process_cpu_seconds ${(usage.user + usage.system) / 1e6}`,
      "# TYPE trixus_event_loop_collection_active gauge",
      `trixus_event_loop_collection_active ${this.started ? 1 : 0}`,
    );
    // Cumulative since start; unavailable is not represented as a measured zero.
    if (this.started)
      lines.push(
        "# TYPE trixus_event_loop_p99_ms gauge",
        `trixus_event_loop_p99_ms ${this.loop.percentile(99) / 1e6}`,
      );
    return lines.join("\n") + "\n";
  }
}
export const technicalTelemetry = new TechnicalTelemetry();
