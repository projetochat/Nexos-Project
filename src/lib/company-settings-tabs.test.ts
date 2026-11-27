import { expect, it } from "vitest";
import { allowedCompanySettingsTabs } from "./company-settings-tabs";
const full = {
  roleKey: "tenant_admin",
  permissions: [
    "settings.manage",
    "contacts.read",
    "roles.read",
    "menu.configure",
    "central.access",
    "platform.table_dictionary.read",
  ],
};
it("keeps the approved order", () => {
  expect(allowedCompanySettingsTabs(full, true).map((t) => t.id)).toEqual([
    "menu",
    "padrao-cadastros",
    "campos-adicionais",
    "variables",
    "dicionario-elementos",
    "dicionario-tabelas",
  ]);
});
it("restricts the dictionary to the registered root grants", () => {
  expect(
    allowedCompanySettingsTabs(
      { ...full, permissions: full.permissions.filter((p) => p !== "central.access") },
      true,
    ).some((t) => t.id === "dicionario-elementos"),
  ).toBe(false);
});
it("requires the consolidated General permission after legacy grant migration", () => {
  expect(
    allowedCompanySettingsTabs({ permissions: ["menu.configure"] }, true).map((t) => t.id),
  ).toEqual([]);
  expect(allowedCompanySettingsTabs({ permissions: ["menu.configure"] }, false)).toEqual([]);
});
it("opens General definitions without operational contact permissions", () => {
  expect(
    allowedCompanySettingsTabs({ permissions: ["settings.manage"] }, false).map((t) => t.id),
  ).toEqual(["padrao-cadastros", "campos-adicionais", "variables"]);
});
it("denies portal and anonymous contexts", () => {
  expect(allowedCompanySettingsTabs({ ...full, roleKey: "customer_portal" }, true)).toEqual([]);
  expect(allowedCompanySettingsTabs(null, true)).toEqual([]);
});

it("uses General access for the dictionary while preserving the root boundary", () => {
  expect(
    allowedCompanySettingsTabs(
      {
        ...full,
        permissions: full.permissions.filter((p) => p !== "platform.table_dictionary.read"),
      },
      true,
    ).some((t) => t.id === "dicionario-tabelas"),
  ).toBe(true);
  expect(
    allowedCompanySettingsTabs(
      { ...full, permissions: full.permissions.filter((p) => p !== "central.access") },
      true,
    ).some((t) => t.id === "dicionario-tabelas"),
  ).toBe(false);
  expect(allowedCompanySettingsTabs(full, true).some((t) => t.id === "dicionario-tabelas")).toBe(
    true,
  );
});
