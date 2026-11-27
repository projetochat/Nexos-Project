/** Shared rule for present and future numbering controls. */
export function protocolFormatUsesYear(format: string, pattern?: string | null): boolean {
  if (format === "CUSTOM") return !pattern || /\{(?:YEAR|DATE)\}/.test(pattern);
  return ["YEAR_SEQUENCE", "YEAR_MONTH_SEQUENCE", "DATE_SEQUENCE"].includes(format);
}
