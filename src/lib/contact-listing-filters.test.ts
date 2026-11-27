import { expect, it } from "vitest";
import {
  CHAT_FILTER_DEFAULTS,
  contactListingFilters,
  type ChatFilterSettings,
} from "./chat-filter-configuration";
it("keeps Contacts filters independent from every editable Chat filter", () => {
  const settings: ChatFilterSettings = {
    revision: 1,
    configuration: {
      ...CHAT_FILTER_DEFAULTS,
      customers: true,
      instances: true,
      contactFields: ["contactProfile"],
    },
    defaults: { ...CHAT_FILTER_DEFAULTS, instances: false },
  };
  const before = contactListingFilters(settings);
  expect(before).toMatchObject({ customers: false, instances: false, contactFields: ["tags"] });
  expect(
    contactListingFilters({
      ...settings,
      configuration: { ...CHAT_FILTER_DEFAULTS, contactFields: [] },
    }),
  ).toEqual(before);
  expect(
    contactListingFilters({ ...settings, defaults: { ...settings.defaults, instances: true } })
      .instances,
  ).toBe(true);
});
