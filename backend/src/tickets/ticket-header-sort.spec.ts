import { describe, it, expect } from "vitest";
import { orderBy } from "./tickets.service";
describe("ticket column ordering", () => {
  it("keeps existing default and legacy priority order", () => {
    expect(orderBy()).toEqual([{ createdAt: "desc" }]);
    expect(orderBy("priority")).toEqual([{ priority: "desc" }, { createdAt: "desc" }]);
  });
  it("sorts allowed fields before pagination with stable id tie breaker", () => {
    for (const field of [
      "number",
      "title",
      "priority",
      "status",
      "category",
      "createdAt",
      "closedAt",
    ])
      expect(orderBy(field, "asc")).toEqual([{ [field]: "asc" }, { id: "asc" }]);
  });
  it("uses customer relationship without accepting arbitrary property paths", () => {
    expect(orderBy("customer", "desc")).toEqual([{ customer: { name: "desc" } }, { id: "asc" }]);
    expect(orderBy("tenant.secret", "desc")).toEqual([{ createdAt: "desc" }]);
  });
});
