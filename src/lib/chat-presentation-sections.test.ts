import { describe, it, expect } from "vitest";
import { CHAT_FILTER_DEFAULTS } from "./chat-filter-configuration";
import { presentationSectionPayload, presentationSectionPatch } from "./chat-presentation-sections";
const baseline = {
  ...CHAT_FILTER_DEFAULTS,
  printLogs: true,
  printCorporateData: false,
  contactFields: ["tags"],
  cardFields: { customer: true, department: true, profile: true },
};
const draft = {
  ...baseline,
  instances: true,
  contactFields: ["contactProfile"],
  cardFields: { customer: false, department: true, profile: false },
};
describe("independent Chat presentation saves", () => {
  it("filter save preserves persisted cards and print settings, ignoring other unsaved draft", () => {
    const saved = presentationSectionPayload(baseline, draft, "filters");
    expect(saved.instances).toBe(true);
    expect(saved.contactFields).toEqual(["contactProfile"]);
    expect(saved.cardFields).toEqual(baseline.cardFields);
    expect(saved.printLogs).toBe(true);
    expect(presentationSectionPatch(draft, "cards")).toEqual({ cardFields: draft.cardFields });
  });
  it("card save preserves persisted filters and print settings", () => {
    const saved = presentationSectionPayload(baseline, draft, "cards");
    expect(saved.cardFields).toEqual(draft.cardFields);
    expect(saved.instances).toBe(false);
    expect(saved.contactFields).toEqual(["tags"]);
    expect(saved.printLogs).toBe(true);
  });
});
