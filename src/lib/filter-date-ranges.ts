import { taskDayBoundary } from "@/lib/task-management";
export function nextFilterDate(date: string) {
  const next = new Date(date + "T12:00:00Z");
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}
export function localFilterDate(value: string | undefined, exclusiveEnd = false) {
  if (!value) return "";
  const date = new Date(value);
  if (exclusiveEnd) date.setDate(date.getDate() - 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
/** Telemetry API end is exclusive; the visible end date includes its whole civil day. */
export function telemetryFilterDateRange(start: string, end: string) {
  return {
    from: start ? new Date(start + "T00:00:00").toISOString() : undefined,
    to: end ? new Date(nextFilterDate(end) + "T00:00:00").toISOString() : undefined,
  };
}
/** Task API end is inclusive; retain tenant-zone day boundaries, including DST. */
export function taskFilterDateRange(start: string, end: string, timezone: string) {
  return {
    start: start ? taskDayBoundary(start, timezone) : undefined,
    end: end
      ? new Date(Date.parse(taskDayBoundary(nextFilterDate(end), timezone)) - 1).toISOString()
      : undefined,
  };
}
