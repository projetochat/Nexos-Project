import { DASHBOARD_PERIOD_OPTIONS, datesForOperationalPeriod } from "./operational-filters";
import type { OperationalPeriod } from "./trixus-api";
export type ListingPeriod = OperationalPeriod | "all";
export const LISTING_PERIOD_OPTIONS = [
  { value: "all" as const, label: "Selecione" },
  ...DASHBOARD_PERIOD_OPTIONS,
];
export function datesForListingPeriod(period: ListingPeriod) {
  return period === "all" ? { start: "", end: "" } : datesForOperationalPeriod(period);
}
export function withinListingDates(value: string, dates: { start: string; end: string }) {
  const day = value.slice(0, 10);
  return (!dates.start || day >= dates.start) && (!dates.end || day <= dates.end);
}
