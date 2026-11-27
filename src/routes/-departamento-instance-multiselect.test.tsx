import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
describe("Department instances belong to access profiles", () => {
  it("does not submit or render the retired physical association", () => {
    const source = readFileSync("src/modules/directory/departments.tsx", "utf8");
    expect(source).not.toContain('Field label="Instâncias"');
    expect(source).not.toContain("connectionIds:");
  });
});
