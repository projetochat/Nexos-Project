import { matchesSearch as searchTextMatches } from "@/lib/search-text";
type SubscriptionListingRow = {
  createdAt?: string | null;
  startsAt?: string | null;
  currentPeriodStart?: string | null;
  status: string;
  plan: { name: string };
};
type ListingClient = { name: string; responsibleName: string; city: string; state: string };
type ListingFilters = {
  status: string;
  city: string;
  uf: string;
  query: string;
  from: number;
  to: number;
};
const normalized = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

/** Listing periods describe registration, never the future contractual start. */
export function filterSubscriptionListing<T extends SubscriptionListingRow>(
  rows: T[],
  filters: ListingFilters,
  clientFor: (row: T) => ListingClient,
  normalizeStatus: (status: string) => string,
): T[] {
  return rows.filter((row) => {
    const client = clientFor(row);
    const registeredAt = new Date(
      row.createdAt ?? row.startsAt ?? row.currentPeriodStart ?? "",
    ).getTime();
    return (
      (!filters.status || normalizeStatus(row.status) === filters.status) &&
      (!filters.city || client.city === filters.city) &&
      (!filters.uf || client.state === filters.uf) &&
      (!filters.from || registeredAt >= filters.from) &&
      (!filters.to || registeredAt <= filters.to) &&
      (!filters.query.trim() ||
        searchTextMatches(
          normalized(`${client.name} ${client.responsibleName} ${row.plan.name}`),
          normalized(filters.query),
        ))
    );
  });
}
