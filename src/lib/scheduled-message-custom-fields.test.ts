import { describe, expect, it } from "vitest";
import { scheduledMessageCustomFields } from "./scheduled-message-custom-fields";

describe("scheduled message custom fields", () => {
  it("keeps contact and customer field scopes explicit and omits empty keys", () => {
    expect(
      scheduledMessageCustomFields(
        [
          { label: "Contato", variableKey: "contact_key" },
          { label: "Ignorado", variableKey: "  " },
        ],
        [{ label: "Cliente", variableKey: "customer_key" }],
      ),
    ).toEqual([
      { label: "Contato", variableKey: "contact_key", table: "CONTACTS" },
      { label: "Cliente", variableKey: "customer_key", table: "CUSTOMERS" },
    ]);
  });
});
