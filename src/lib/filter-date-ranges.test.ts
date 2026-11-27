import { it, expect } from "vitest";
import {
  nextFilterDate,
  taskFilterDateRange,
  telemetryFilterDateRange,
  localFilterDate,
} from "./filter-date-ranges";
it("keeps month/year date transitions and exclusive telemetry end", () => {
  expect(nextFilterDate("2026-12-31")).toBe("2027-01-01");
  const range = telemetryFilterDateRange("2026-12-31", "2026-12-31");
  expect(localFilterDate(range.from)).toBe("2026-12-31");
  expect(localFilterDate(range.to, true)).toBe("2026-12-31");
  expect(localFilterDate(range.to)).toBe("2027-01-01");
  expect(telemetryFilterDateRange("", "")).toEqual({ from: undefined, to: undefined });
});
it("keeps tenant timezone and inclusive day end through a DST transition", () => {
  const range = taskFilterDateRange("2026-03-08", "2026-03-08", "America/New_York");
  expect(range.start).toBe("2026-03-08T05:00:00.000Z");
  expect(range.end).toBe("2026-03-09T03:59:59.999Z");
  expect(Date.parse(range.end!) - Date.parse(range.start!) + 1).toBe(23 * 3600000);
});
