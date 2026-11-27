import { describe, expect, it } from "vitest";
import { isExactListSelection } from "./list-selection-content";

describe("list selection content", () => {
  const source = {
    direction: "INBOUND",
    interactiveData: { kind: "list", sections: [{ options: [{ title: "Falar com Atendente" }] }] },
  };
  it("preserves the exact menu option instead of adding the agent signature", () => {
    expect(isExactListSelection(source, "Falar com Atendente")).toBe(true);
  });
  it("keeps normal quoted messages and nonmatching text signed", () => {
    expect(isExactListSelection(source, "Outra mensagem")).toBe(false);
    expect(isExactListSelection(source, "*Atendente:*\n\nFalar com Atendente")).toBe(false);
    expect(isExactListSelection(null, "Falar com Atendente")).toBe(false);
    expect(isExactListSelection({ ...source, direction: "OUTBOUND" }, "Falar com Atendente")).toBe(
      false,
    );
  });
  it("does not treat malformed or other interactive messages as a list selection", () => {
    for (const interactiveData of [
      {},
      { kind: "list", sections: [null, {}] },
      { kind: "quick-reply", options: [] },
    ]) {
      expect(
        isExactListSelection({ direction: "INBOUND", interactiveData }, "Falar com Atendente"),
      ).toBe(false);
    }
  });
});
