import { describe, expect, it } from "vitest";
import { conversationDayLabel } from "./conversation-day-label";

describe("conversationDayLabel", () => {
  it("labels today, yesterday, and older message days in local calendar time", () => {
    const today = new Date(2026, 10, 26, 12, 0);
    expect(conversationDayLabel(new Date(2026, 10, 26, 0, 5), today)).toBe("Hoje");
    expect(conversationDayLabel(new Date(2026, 10, 25, 23, 55), today)).toBe("Ontem");
    expect(conversationDayLabel(new Date(2026, 10, 24, 12, 0), today)).toBe("24 de nov. de 2026");
  });
});
