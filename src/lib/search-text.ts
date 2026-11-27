/** Search-only projection: never use this to rewrite stored values or identifiers. */
export function normalizeSearchText(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]/gu, "");
}
export function matchesSearch(
  value: string | null | undefined,
  query: string | null | undefined,
): boolean {
  return normalizeSearchText(value).includes(normalizeSearchText(query));
}
