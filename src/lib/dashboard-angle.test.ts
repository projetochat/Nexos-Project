import { expect, it } from "vitest";
import { snapDashboardAngle } from "./dashboard-angle";
it.each([-90, -45, 0, 45, 90])(
  "holds the pointer near %s degrees and releases outside the detent",
  (point) => {
    expect(snapDashboardAngle(point)).toBe(point);
    if (point > -90) {
      expect(snapDashboardAngle(point - 4)).toBe(point);
      expect(snapDashboardAngle(point - 5)).toBe(point - 5);
    }
    if (point < 90) {
      expect(snapDashboardAngle(point + 4)).toBe(point);
      expect(snapDashboardAngle(point + 5)).toBe(point + 5);
    }
  },
);
it("keeps fine values outside the detents and clamps endpoints", () => {
  expect(snapDashboardAngle(23)).toBe(23);
  expect(snapDashboardAngle(-31)).toBe(-31);
  expect(snapDashboardAngle(120)).toBe(90);
  expect(snapDashboardAngle(-120)).toBe(-90);
});
