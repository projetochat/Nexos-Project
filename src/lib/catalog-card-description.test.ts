import { describe, expect, it } from "vitest";
import { catalogCardDescription } from "./catalog-card-description";

describe("Tag and Department card descriptions", () => {
  it("keeps descriptions up to40characters without dots", () => {
    expect(catalogCardDescription("Short description")).toBe("Short description");
    expect(catalogCardDescription("a".repeat(40))).toBe("a".repeat(40));
  });
  it("adds three dots only after the first40characters", () => {
    expect(catalogCardDescription("a".repeat(40) + "b")).toBe("a".repeat(40) + "...");
    expect(catalogCardDescription("  " + "a".repeat(40) + "  ")).toBe("a".repeat(40));
  });
  it("does not split Unicode surrogate pairs at the boundary", () => {
    expect(catalogCardDescription("a".repeat(39) + "😀b")).toBe("a".repeat(39) + "😀...");
  });
});
