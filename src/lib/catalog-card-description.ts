/** Descriptions on Tag and Department cards; the saved value remains untouched. */
export function catalogCardDescription(value: string): string {
  const text = value.trim();
  const characters = Array.from(text);
  return characters.length > 40 ? `${characters.slice(0, 40).join("")}...` : text;
}
