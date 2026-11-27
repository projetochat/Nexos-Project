/** Only a verified inbound menu option is sent verbatim, without the agent signature. */
export function isExactListSelection(
  source: { direction?: string; interactiveData?: unknown } | null,
  content: string,
): boolean {
  if (!source || source.direction !== "INBOUND" || !source.interactiveData) return false;
  const menu = source.interactiveData as Record<string, unknown>;
  if (menu.kind !== "list" || !Array.isArray(menu.sections)) return false;
  return menu.sections.some((section: unknown) => {
    if (!section || typeof section !== "object") return false;
    const options = (section as Record<string, unknown>).options;
    return (
      Array.isArray(options) &&
      options.some(
        (option: unknown) =>
          !!option &&
          typeof option === "object" &&
          typeof (option as Record<string, unknown>).title === "string" &&
          (option as Record<string, unknown>).title === content,
      )
    );
  });
}

export function listSelectionId(
  source: { interactiveData?: unknown } | null,
  title: string,
): string | null {
  const data = source?.interactiveData as
    | { sections?: Array<{ options?: Array<{ title?: string; rowId?: string }> }> }
    | undefined;
  const rows =
    data?.sections
      ?.flatMap((section) => section.options ?? [])
      .filter((row) => row.title === title) ?? [];
  return rows.length === 1 && typeof rows[0].rowId === "string" ? rows[0].rowId : null;
}

export function readListResponse(
  value: unknown,
): { title: string; rowId?: string | null } | undefined {
  if (!value || typeof value !== "object") return undefined;
  const data = value as Record<string, unknown>;
  if (data.kind !== "list-response" || typeof data.title !== "string" || !data.title.trim())
    return undefined;
  return { title: data.title, rowId: typeof data.rowId === "string" ? data.rowId : null };
}
