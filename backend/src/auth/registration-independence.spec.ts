import { describe, expect, it } from "vitest";
import { isIndependentRegistrationRequest } from "./jwt-auth.guard";
import { chatModulePermissionAllowed } from "./module-permissions";
import { withChatCampaignDependency } from "../platform/plan-entitlement.service";
describe("D-021 shared registrations and Chat capabilities", () => {
  it.each([
    ["GET", "/crm/customers"],
    ["POST", "/crm/customers/id/branches"],
    ["PATCH", "/crm/contacts/id/customer"],
    ["GET", "/crm/contacts/options"],
    ["GET", "/tenant/entitlements"],
    ["GET", "/locations/countries"],
    ["POST", "/roles"],
    ["GET", "/subscriptions/products"],
    ["GET", "/tickets"],
    ["GET", "/ai/agents"],
  ])("allows independent registration request %s %s through the setup boundary", (method, path) => {
    expect(isIndependentRegistrationRequest(method, path)).toBe(true);
  });
  it.each([
    ["POST", "/crm/contacts/id/start-conversation"],
    ["POST", "/crm/contacts/import/agenda"],
    ["GET", "/crm/message-contact-picker"],
    ["GET", "/campaigns"],
    ["POST", "/messages"],
    ["POST", "/ai/ticket-drafts"],
    ["GET", "/messaging/connections/id/qr"],
    ["POST", "/platform/tenants"],
  ])("does not exempt Chat or Central operations %s %s", (method, path) => {
    expect(isIndependentRegistrationRequest(method, path)).toBe(false);
  });
  it("masks Campaigns without changing the saved bits or unrelated modules", () => {
    const saved = Object.freeze({ chat: false, campaigns: true, tickets: true });
    expect(withChatCampaignDependency(saved)).toEqual({
      chat: false,
      campaigns: false,
      tickets: true,
    });
    expect(saved.campaigns).toBe(true);
    expect(withChatCampaignDependency({ ...saved, chat: true }).campaigns).toBe(true);
    expect(chatModulePermissionAllowed("campaigns.create", saved)).toBe(false);
    expect(chatModulePermissionAllowed("connections.read", saved)).toBe(false);
    expect(chatModulePermissionAllowed("contacts.read", saved)).toBe(true);
  });
});
