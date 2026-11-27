/** Only zero-valued indicators use the plain-zero glyph; other values retain typography. */
export function isZeroIndicatorValue(value: unknown): boolean {
  if (typeof value === "number") return value === 0;
  if (typeof value !== "string") return false;
  const numeric = value.replace(/[\p{L}\p{Sc}\s%]/gu, "");
  return /^[+-]?0+(?:[.,]0+)*$/.test(numeric);
}
