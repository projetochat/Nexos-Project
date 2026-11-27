// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from "vitest";
import data from "@emoji-mart/data/sets/15/native.json";
import i18n from "@emoji-mart/data/i18n/pt.json";
import { init, Picker, SearchIndex } from "emoji-mart";
import { bilingualEmojiData, configureEmojiSearch, normalizeEmojiSearch } from "./emoji-search";
import portugueseTerms from "./emoji-search-pt.json";

beforeAll(async () => {
  configureEmojiSearch(SearchIndex, data);
  await init({ data: bilingualEmojiData(data), i18n, locale: "pt", set: "native" });
});

async function ids(query: string): Promise<string[]> {
  return ((await SearchIndex.search(query)) ?? []).map((emoji: { id: string }) => emoji.id);
}

describe("bilingual emoji search with the installed emoji-mart index", () => {
  it.each(["coração", "coracao", "CORAÇÃO", "coraça\u0303o", "heart", "@coração!", ":heart:"])(
    "finds heart for %s",
    async (query) => {
      expect(await ids(query)).toContain("heart");
    },
  );

  it.each(["avião", "aviao", "airplane", "AVIÃO!!!"])("finds airplane for %s", async (query) => {
    expect(await ids(query)).toContain("airplane");
  });

  it("keeps multiple terms, English shortcodes and punctuation consistent", async () => {
    expect(await ids("rosto risonho")).toContain("grinning");
    expect(await ids("rosto-risonho")).toContain("grinning");
    expect(await ids("red-heart")).toContain("heart");
    expect(await ids(":grinning_face:")).toEqual(await ids("grinning_face"));
    expect(await ids("guarda-chuva")).toContain("umbrella");
    expect(await ids("coração")).toEqual(await ids("coracao"));
  });

  it("preserves empty input, emoticons and no-results behavior", async () => {
    expect(await SearchIndex.search("")).toBeNull();
    expect(await ids(":)")).toContain("slightly_smiling_face");
    expect(await ids("<3")).toContain("heart");
    expect(await ids(":D")).toContain("grinning");
    expect(await ids("qzxqzxqzx")).toEqual([]);
    expect(await ids("!!!")).toEqual([]);
  });

  it("does not stack normalization wrappers when reopened", () => {
    const search = SearchIndex.search;
    configureEmojiSearch(SearchIndex, data);
    configureEmojiSearch(SearchIndex, data);
    expect(SearchIndex.search).toBe(search);
  });

  it("covers every bundled emoji in Portuguese without mutating the original data", () => {
    expect(Object.keys(data.emojis).every((id) => id in portugueseTerms)).toBe(true);
    const original = JSON.stringify(data);
    const enriched = bilingualEmojiData(data);
    expect(enriched).not.toBe(data);
    expect(enriched.emojis.heart.keywords).toContain("coracao");
    expect(data.emojis.heart.keywords).not.toContain("coracao");
    expect(JSON.stringify(data)).toBe(original);
  });

  it("normalizes accents and special characters", () => {
    expect(normalizeEmojiSearch("  @CÓRAÇÃO!!!  ")).toBe("coracao");
  });

  it("uses bilingual search in the real picker without changing the typed query", async () => {
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const picker = new Picker({
      data: bilingualEmojiData(data),
      i18n,
      locale: "pt",
      set: "native",
      theme: "light",
      autoFocus: false,
    }) as unknown as HTMLElement;
    document.body.append(picker);
    try {
      await vi.waitFor(() => expect(picker.shadowRoot?.querySelector("input")).toBeTruthy());
      const input = picker.shadowRoot!.querySelector("input")!;
      input.value = "@CORAÇÃO!";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await vi.waitFor(() => {
        const results = [...picker.shadowRoot!.querySelectorAll(".category")].find((category) =>
          category.textContent?.includes(i18n.categories.search),
        );
        expect(results?.querySelector('button[aria-label="❤️"]')).toBeTruthy();
      });
      expect(input.value).toBe("@CORAÇÃO!");
    } finally {
      picker.remove();
      vi.unstubAllGlobals();
    }
  });
});
