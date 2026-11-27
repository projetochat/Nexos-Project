import {
  LISTING_PERIOD_OPTIONS,
  datesForListingPeriod,
  type ListingPeriod,
} from "@/lib/listing-period";
import { DASHBOARD_PERIOD_OPTIONS, datesForOperationalPeriod } from "@/lib/operational-filters";
import type { OperationalPeriod } from "@/lib/trixus-api";

export type FinancialFilters = {
  currency: string;
  q: string;
  nature: string;
  status: string;
  category: string;
  payment: string;
  basis: string;
  period: ListingPeriod;
  dates: { start: string; end: string };
};
export function defaultFinancialFilters(): FinancialFilters {
  return {
    currency: "BRL",
    q: "",
    nature: "",
    status: "",
    category: "",
    payment: "",
    basis: "issued",
    period: "today",
    dates: datesForOperationalPeriod("today"),
  };
}
export function financialFilterKey(userId?: string, tenantId?: string) {
  return userId && tenantId
    ? `trixus.finance.filters.v1:${encodeURIComponent(tenantId)}:${encodeURIComponent(userId)}`
    : null;
}
export function readFinancialFilters(key: string | null): FinancialFilters {
  const defaults = defaultFinancialFilters();
  if (!key || typeof window === "undefined") return defaults;
  try {
    const raw = JSON.parse(window.localStorage.getItem(key) ?? "null");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return defaults;
    const filters = { ...defaults };
    for (const field of ["currency", "q", "nature", "status", "category", "payment"] as const)
      if (typeof raw[field] === "string") filters[field] = raw[field];
    if (["issued", "due"].includes(raw.basis)) filters.basis = raw.basis;
    if (LISTING_PERIOD_OPTIONS.some((p) => p.value === raw.period)) filters.period = raw.period;
    // Relative periods retain their meaning when the user returns on another day.
    filters.dates = datesForListingPeriod(filters.period);
    if (
      filters.period === "custom" &&
      /^\d{4}-\d{2}-\d{2}$/.test(raw.dates?.start ?? "") &&
      /^\d{4}-\d{2}-\d{2}$/.test(raw.dates?.end ?? "")
    )
      filters.dates = { start: raw.dates.start, end: raw.dates.end };
    return filters;
  } catch {
    return defaults;
  }
}
export function writeFinancialFilters(key: string | null, filters: FinancialFilters) {
  if (!key || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(filters));
  } catch {
    /* Unavailable browser storage must not prevent filtering. */
  }
}
