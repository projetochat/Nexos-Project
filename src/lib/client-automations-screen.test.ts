import { expect, it } from "vitest";
import { registrationGroups } from "./registration-catalog";
import { canAccessTenantRoute } from "./session";
it("hides automation from client catalogs and all known direct screen aliases even with automation grants", () => {
  const grants = [
    "automations.read",
    "automations.create",
    "automations.update",
    "automations.delete",
  ];
  expect(
    registrationGroups(grants, { chat: true })
      .flatMap((g) => g.entries)
      .some((e) => e.to === "/cadastros/automacoes"),
  ).toBe(false);
  for (const path of ["/cadastros/automacoes", "/chat/automacoes", "/automacoes"])
    expect(canAccessTenantRoute(path, grants, { chat: true })).toBe(false);
});
it("preserves root access with existing automation permission and still requires the Chat module", () => {
  const grants = ["central.access", "automations.read"];
  expect(
    registrationGroups(grants, { chat: true })
      .flatMap((g) => g.entries)
      .some((e) => e.to === "/cadastros/automacoes"),
  ).toBe(true);
  expect(canAccessTenantRoute("/cadastros/automacoes", grants, { chat: true })).toBe(true);
  expect(canAccessTenantRoute("/cadastros/automacoes", grants, { chat: false })).toBe(false);
});
