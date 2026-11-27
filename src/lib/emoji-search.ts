import type { EmojiMartData } from "@emoji-mart/data";
import portugueseTerms from "./emoji-search-pt.json";

/** Ignore accents/punctuation without changing the text shown in the search input. */
export function normalizeEmojiSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function bilingualEmojiData(data: EmojiMartData): EmojiMartData {
  const translations: Record<string, string[]> = portugueseTerms;
  return {
    ...data,
    categories: data.categories.map((category) => ({ ...category, emojis: [...category.emojis] })),
    emojis: Object.fromEntries(
      Object.entries(data.emojis).map(([id, emoji]) => {
        const terms = [id, emoji.name, ...emoji.keywords, ...(translations[id] ?? [])];
        const keywords = [
          ...new Set(
            terms
              .flatMap((term) => {
                const normalized = normalizeEmojiSearch(term);
                return [normalized, normalized.replace(/\s/g, ""), ...normalized.split(" ")];
              })
              .filter(Boolean),
          ),
        ];
        return [id, { ...emoji, keywords }];
      }),
    ),
  };
}

type SearchIndex = typeof import("emoji-mart").SearchIndex;
const configuredIndexes = new WeakSet<SearchIndex>();

/** Picker and headless search share the same index; install once, across reopenings. */
export function configureEmojiSearch(index: SearchIndex, data: EmojiMartData): void {
  if (configuredIndexes.has(index)) return;
  const search = index.search.bind(index);
  const emoticons = new Set(
    Object.values(data.emojis)
      .flatMap((emoji) => emoji.emoticons ?? [])
      .map((term) => term.toLowerCase()),
  );
  index.search = (value: string, options) => {
    if (emoticons.has(value.trim().toLowerCase())) return search(value.trim(), options);
    const normalized = normalizeEmojiSearch(value);
    // Keep native emoji and emoticon searches intact when there are no letters/numbers.
    return search(normalized || value, options);
  };
  configuredIndexes.add(index);
}
