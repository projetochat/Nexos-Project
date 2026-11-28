import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("./message-traffic-widget.tsx", import.meta.url), "utf8");

describe("MessageTrafficWidget maximized layout", () => {
  it("uses the available card height for the plot and keeps its totals below", () => {
    expect(source).toContain("useDashboardMaximized()");
    expect(source).toContain('className="flex min-h-0 flex-1 flex-col"');
    expect(source).toContain('<ResponsiveContainer width="100%" height="100%">');
    expect(source).toContain('className="mx-auto mt-1 shrink-0 w-full');
    expect(source).not.toContain('height={maximized ? "58%" : 260}');
    expect(source).toContain("data-message-traffic-visual");
  });
});
