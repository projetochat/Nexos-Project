import { expect, it } from "vitest";
import { sourceContainsCode } from "./source-code-contract";
it("ignores only code whitespace, comments and equivalent string delimiters", () => {
  expect(sourceContainsCode("if (locked)\n return 'Denied';", 'if(locked) return "Denied"')).toBe(
    true,
  );
  expect(
    sourceContainsCode(
      '<Action\n label="Visualizar"\n disabled={locked} />',
      '<Action label="Visualizar" disabled={locked}',
    ),
  ).toBe(true);
  expect(sourceContainsCode("const flag = /* reviewed */ true", "flag=true")).toBe(true);
});
it("retains guards, operator identity and literal contents", () => {
  expect(sourceContainsCode("disabled={active !== false}", "disabled={active === false}")).toBe(
    false,
  );
  expect(sourceContainsCode('label="Excluir"', 'label="Visualizar"')).toBe(false);
  expect(sourceContainsCode('className="px-4 py-3"', 'className="px-3 py-3"')).toBe(false);
  expect(sourceContainsCode('title="two  spaces"', 'title="two spaces"')).toBe(false);
});
