import { describe, expect, it } from "vitest";
import { selectedInteractiveOption } from "./interactive-answer";
describe("selected interactive option", () => {
  const options = ["Quero simular", "Agora não"];
  it("matches a plain selection", () =>
    expect(selectedInteractiveOption("Quero simular", options)).toBe("Quero simular"));
  it("matches the public attendant signature after refresh", () =>
    expect(selectedInteractiveOption("*Douglas Rezende:*\n\nQuero simular", options)).toBe(
      "Quero simular",
    ));
  it("supports the bold signature variant", () =>
    expect(selectedInteractiveOption("**Douglas Rezende:**\r\nAgora não", options)).toBe(
      "Agora não",
    ));
  it("does not mistake other quoted replies for choices", () =>
    expect(
      selectedInteractiveOption("*Douglas Rezende:*\n\nQuero simular depois", options),
    ).toBeUndefined());
});
