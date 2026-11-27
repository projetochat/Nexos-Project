import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import { formatPhoneVariable, onlyDigits } from "./input-masks";
import { normalizeOptionLabel } from "./sort-options";

export function matchesGroupContactSearch(
  contact: { name: string; phone?: string | null; normalizedPhone?: string | null },
  query: string,
) {
  const normalizedQuery = normalizeOptionLabel(query);
  if (!normalizedQuery) return true;
  const digits = onlyDigits(query);
  return (
    searchTextMatches(normalizeOptionLabel(contact.name), normalizedQuery) ||
    searchTextMatches(normalizeOptionLabel(contact.phone ?? ""), normalizedQuery) ||
    (digits.length > 0 &&
      onlyDigits(contact.normalizedPhone || contact.phone || "").includes(digits))
  );
}

export function formatGroupContactPhone(value?: string | null) {
  if (!value) return "-";
  return formatPhoneVariable(value.split("@")[0] ?? value) || value;
}
