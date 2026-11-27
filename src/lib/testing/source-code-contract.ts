import ts from "typescript";
import { expect } from "vitest";

/** Formatting-independent source assertions retain token kinds, operators and decoded literal values. */
export function sourceCodeTokens(source: string): string[] {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.JSX, source);
  const tokens: string[] = [];
  const templateDepth: number[] = [];
  for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan()) {
    if (token === ts.SyntaxKind.TemplateHead) templateDepth.push(0);
    else if (templateDepth.length && token === ts.SyntaxKind.OpenBraceToken)
      templateDepth[templateDepth.length - 1]++;
    else if (templateDepth.length && token === ts.SyntaxKind.CloseBraceToken) {
      if (templateDepth[templateDepth.length - 1] === 0) {
        token = scanner.reScanTemplateToken(false);
        if (token === ts.SyntaxKind.TemplateTail) templateDepth.pop();
      } else templateDepth[templateDepth.length - 1]--;
    }
    const value =
      token === ts.SyntaxKind.StringLiteral ||
      token === ts.SyntaxKind.NoSubstitutionTemplateLiteral ||
      token === ts.SyntaxKind.TemplateHead ||
      token === ts.SyntaxKind.TemplateMiddle ||
      token === ts.SyntaxKind.TemplateTail
        ? scanner.getTokenValue()
        : scanner.getTokenText();
    tokens.push(`${token}:${JSON.stringify(value)}`);
  }
  return tokens;
}
export function sourceContainsCode(source: string, fragment: string): boolean {
  if (source.includes(fragment)) return true;
  const expected = sourceCodeTokens(fragment);
  if (!expected.length) return false;
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.JSX, fragment);
  const first = scanner.scan();
  const quoted =
    first === ts.SyntaxKind.StringLiteral || first === ts.SyntaxKind.NoSubstitutionTemplateLiteral;
  const anchor = quoted ? scanner.getTokenValue() : scanner.getTokenText();
  if (!anchor) return false;
  // Start scanning at the fragment's own token boundary. A free-running TS scanner cannot
  // recover contextual JSX/template modes from unrelated earlier code in an entire file.
  for (
    let offset = source.indexOf(anchor);
    offset >= 0;
    offset = source.indexOf(anchor, offset + 1)
  ) {
    const start = quoted ? offset - 1 : offset;
    if (start < 0) continue;
    const actual = sourceCodeTokens(source.slice(start, start + fragment.length * 4 + 2048));
    if (expected.every((token, index) => actual[index] === token)) return true;
  }
  return false;
}
export function expectSourceContains(actual: unknown, expected: unknown, present = true): void {
  if (typeof actual !== "string" || typeof expected !== "string") {
    if (present) expect(actual).toContain(expected);
    else expect(actual).not.toContain(expected);
    return;
  }
  expect(
    sourceContainsCode(actual, expected),
    `Source must ${present ? "contain" : "exclude"} code: ${expected}`,
  ).toBe(present);
}
