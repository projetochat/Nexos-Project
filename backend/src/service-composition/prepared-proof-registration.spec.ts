import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const cases = [
  {
    file: "verify-chat-processes-isolated.ts",
    guard: "guard",
    condition: 'name === "campaigns-processor"',
    exportRoot: "domain",
    module: "CampaignsProcessorModule",
    argument: "proofAdmission",
  },
  {
    file: "verify-chat-processes-isolated.ts",
    guard: "guard",
    condition: 'name === "chat-outbound"',
    exportRoot: "domain",
    module: "ChatOutboundModule",
    argument: "proofAdmission",
  },
  {
    file: "verify-chat-processes-isolated.ts",
    guard: "guard",
    condition: 'name === "realtime-processor"',
    exportRoot: "domain",
    module: "RealtimeProcessorModule",
    argument: "() => true",
  },
  {
    file: "verify-chat-processes-isolated.ts",
    guard: "guard",
    condition: 'name === "chat-maintenance"',
    exportRoot: "domain",
    module: "ChatMaintenanceModule",
    argument: "() => true",
  },
  {
    file: "verify-tickets-composition-isolated.ts",
    guard: "fixtureOnly",
    condition: 'domain === "realtime-processor"',
    exportRoot: "composition",
    module: "RealtimeProcessorModule",
    argument: "() => true",
  },
  {
    file: "verify-tickets-delivery-isolated.ts",
    guard: "guard",
    condition: "processor",
    exportRoot: "domain",
    module: "TicketsProcessorModule",
    argument: "() => true",
  },
];

function nodes(root: ts.Node, predicate: (node: ts.Node) => boolean): ts.Node[] {
  const found: ts.Node[] = [];
  const visit = (node: ts.Node) => {
    if (predicate(node)) found.push(node);
    ts.forEachChild(node, visit);
  };
  visit(root);
  return found;
}

describe("explicit synthetic registration in disposable proof consumers", () => {
  it.each(cases)(
    "registers only the known processor after the child guard in $file",
    ({ file, guard, condition, exportRoot, module, argument }) => {
      // Read source only. Never import or execute these database-mutating proof scripts here.
      const text = readFileSync(resolve(__dirname, "../../scripts", file), "utf8");
      const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
      const child = source.statements.find(
        (n) => ts.isFunctionDeclaration(n) && n.name?.text === "child",
      ) as ts.FunctionDeclaration;
      expect(child?.body?.statements[0].getText(source)).toBe(`${guard}();`);
      const branches = nodes(
        child,
        (n) => ts.isIfStatement(n) && n.expression.getText(source) === condition,
      ) as ts.IfStatement[];
      expect(branches).toHaveLength(1);
      const allCalls = nodes(
        child,
        (n) => ts.isCallExpression(n) && n.expression.getText(source).endsWith(".register"),
      ) as ts.CallExpression[];
      const allowed = cases
        .filter((c) => c.file === file)
        .map((c) => `${c.exportRoot}.${c.module}.register`)
        .sort();
      expect(allCalls.map((call) => call.expression.getText(source)).sort()).toEqual(allowed);
      const calls = nodes(
        branches[0].thenStatement,
        (n) => ts.isCallExpression(n) && n.expression.getText(source).endsWith(".register"),
      ) as ts.CallExpression[];
      expect(calls).toHaveLength(1);
      expect(calls[0].expression.getText(source)).toBe(`${exportRoot}.${module}.register`);
      expect(calls[0].arguments[0].getText(source)).toBe(argument);
      if (argument === "proofAdmission") {
        expect(branches[0].thenStatement.getText(source)).toContain(
          "new OwnershipAdmission(() => 0, 30000, 6000)",
        );
        expect(branches[0].thenStatement.getText(source)).toContain(
          "assert.equal(proofAdmission.confirm(proofAdmission.beginAcquisition()), true)",
        );
      }
      expect(calls[0].pos).toBeGreaterThan(branches[0].thenStatement.pos);
      expect(calls[0].end).toBeLessThan(branches[0].thenStatement.end);
      const wrapper = nodes(
        branches[0].thenStatement,
        ts.isClassDeclaration,
      ) as ts.ClassDeclaration[];
      expect(wrapper).toHaveLength(1);
      const decorator = ts.getDecorators(wrapper[0])?.[0];
      expect(decorator?.getText(source)).toContain("@Module({ imports:");
      expect(decorator?.getText(source)).toContain(calls[0].getText(source));
      const bootstrap = nodes(
        child,
        (n) => ts.isCallExpression(n) && n.expression.getText(source) === "startServiceApplication",
      ) as ts.CallExpression[];
      expect(bootstrap).toHaveLength(1);
      expect(bootstrap[0].arguments[0].getText(source)).toBe("proofComposition");
      expect(bootstrap[0].pos).toBeGreaterThan(branches[0].end);
      expect(text).toContain('assert.equal(process.env.NODE_ENV, "test")');
      expect(text).toContain('assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true")');
      expect(text).toContain('assert.equal(url.hostname, "127.0.0.1")');
      expect(text).toContain('assert.equal(url.pathname, "/trixus_test_architecture")');
      expect(text).toContain("trixus.architecture_disposable");
      expect(text).toContain("TRIXUS_ARCHITECTURE_RESOURCE_TOKEN");
    },
  );
});
