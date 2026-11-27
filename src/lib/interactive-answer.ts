/** Match the actual option, accepting the existing public attendant signature. */
export function selectedInteractiveOption(content: string, options: string[]): string | undefined {
  const value = content.trim();
  const exact = options.find((option) => option.trim() === value);
  if (exact) return exact;
  const signed =
    value.match(/^\*\*[^*\r\n]+:\*\*\s*\r?\n+([\s\S]*)$/) ??
    value.match(/^\*[^*\r\n]+:\*\s*\r?\n+([\s\S]*)$/);
  return signed ? options.find((option) => option.trim() === signed[1].trim()) : undefined;
}
