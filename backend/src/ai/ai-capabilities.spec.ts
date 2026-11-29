import { describe, expect, it } from "vitest";
import { normalizeAiSettings, validateAiFunction } from "./ai-capabilities";
describe("AI module contract", () => {
  it("never exposes chat-only functions to Tickets or unimplemented modules", () => {
    for (const name of ["ATTENDANT", "COPILOT", "SUGGESTION"])
      expect(() => validateAiFunction("TICKETS", name)).toThrow();
    expect(validateAiFunction("CHAT", "SUMMARY")).toBe("SUMMARY");
    expect(validateAiFunction("TICKETS", "SUMMARY")).toBe("SUMMARY");
    expect(() => validateAiFunction("TELEMETRY", "SUMMARY")).toThrow();
  });
  it("keeps automation and scoring off unless explicitly configured", () => {
    const settings = normalizeAiSettings(null);
    expect(settings.automaticEnabled).toBe(false);
    expect(settings.summaryOnClose).toBe(false);
    expect(settings.summaryBlocks).not.toContain("quality");
    expect(settings.connectionIds).toEqual([]);
  });
  it("rejects malformed and ambiguous settings before execution", () => {
    for (const value of [
      { summaryBlocks: [["reason"]] },
      { automaticEnabled: "true" },
      { inactivityMinutes: 0 },
      { inactivityMinutes: 1.5 },
      { connectionIds: ["foreign"] },
    ])
      expect(() => normalizeAiSettings(value)).toThrow();
  });
});

import { aiFunctionEnabled } from "./ai-capabilities";
it("enables optional capabilities independently without changing control mode", () => {
  const agent = {
    functionality: "COPILOT",
    settingsJson: { summaryEnabled: true, suggestionEnabled: false },
  };
  expect(aiFunctionEnabled(agent, "COPILOT")).toBe(true);
  expect(aiFunctionEnabled(agent, "SUMMARY")).toBe(true);
  expect(aiFunctionEnabled(agent, "SUGGESTION")).toBe(false);
  expect(aiFunctionEnabled(agent, "ATTENDANT")).toBe(false);
});
it("retains legacy single-function agents", () => {
  expect(aiFunctionEnabled({ functionality: "SUMMARY" }, "SUMMARY")).toBe(true);
  expect(aiFunctionEnabled({ functionality: "SUGGESTION" }, "SUGGESTION")).toBe(true);
});
