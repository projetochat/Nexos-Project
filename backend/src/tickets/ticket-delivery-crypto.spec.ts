import { describe, expect, it } from "vitest";
import { ConfigService } from "@nestjs/config";
import { sealTicketDelivery, openTicketDelivery } from "./ticket-delivery-crypto";
const first = Buffer.alloc(32, 1).toString("base64"),
  second = Buffer.alloc(32, 2).toString("base64");
const configuration = (keys: Record<string, string> = { first }, active = "first") =>
  new ConfigService({
    TRIXUS_TICKETS_DELIVERY_KEYS_JSON: JSON.stringify(keys),
    TRIXUS_TICKETS_DELIVERY_ACTIVE_KEY_ID: active,
  });
describe("encrypted ticket delivery intent", () => {
  it("authenticates tenant/invitation and hides the activation token and recipient", () => {
    const input = {
      to: "synthetic@architecture.invalid",
      url: "https://example.invalid?invite=secret-token",
    };
    const box = sealTicketDelivery(configuration(), "tenant-a", "invitation-a", input);
    expect(JSON.stringify(box)).not.toContain("secret-token");
    expect(JSON.stringify(box)).not.toContain(input.to);
    expect(openTicketDelivery(configuration(), "tenant-a", "invitation-a", box)).toEqual(input);
    expect(() => openTicketDelivery(configuration(), "tenant-b", "invitation-a", box)).toThrow();
    expect(() => openTicketDelivery(configuration(), "tenant-a", "invitation-b", box)).toThrow();
    expect(() =>
      openTicketDelivery(configuration(), "tenant-a", "invitation-a", {
        ...box,
        ciphertext: Buffer.from("tampered").toString("base64"),
      }),
    ).toThrow();
  });
  it("keeps pending intents readable during explicit key rotation and fails closed without the old key", () => {
    const box = sealTicketDelivery(configuration(), "t", "i", { value: 1 });
    expect(openTicketDelivery(configuration({ first, second }, "second"), "t", "i", box)).toEqual({
      value: 1,
    });
    expect(() => openTicketDelivery(configuration({ first: second }), "t", "i", box)).toThrow();
    expect(() => sealTicketDelivery(new ConfigService(), "t", "i", {})).toThrow();
    expect(() => sealTicketDelivery(configuration({ first: "bad" }), "t", "i", {})).toThrow();
  });
});
