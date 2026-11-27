import { it, expect } from "vitest";
import { productItemChoice, chooseProductItems } from "./product-item-choice";
it("combines Chat users and connections preserving existing item IDs", () => {
  const p = {
    moduleKey: "chat",
    items: [{ id: "user", kind: "USERS" as const, name: "Usuários", icon: "Users" }],
  };
  const items = chooseProductItems(p, "USERS_CONNECTIONS");
  expect(items.map((i) => i.kind)).toEqual(["USERS", "CONNECTIONS"]);
  expect(items[0].id).toBe("user");
  expect(productItemChoice({ ...p, items })).toBe("USERS_CONNECTIONS");
});
it("rejects bundle outside Chat and permits the two independent choices", () => {
  for (const moduleKey of ["tickets", "telemetry", "appointments", undefined]) {
    const p = { moduleKey, items: [] };
    expect(() => chooseProductItems(p, "USERS_CONNECTIONS")).toThrow(/somente/);
    expect(chooseProductItems(p, "USERS")).toHaveLength(1);
    expect(chooseProductItems(p, "TENANT_LICENSE")).toHaveLength(1);
  }
});
