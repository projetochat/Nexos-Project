import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect } from "vitest";
import { TelemetryPage } from "./page";
import { loadTelemetryWorkspace } from "./workspace";
describe("telemetry independent UI admission", () => {
  it("does not expose data or action controls without a resolved license", () => {
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <TelemetryPage />
      </QueryClientProvider>,
    );
    expect(html).toContain("precisa estar liberado");
    expect(html).not.toContain("Assumir tratamento");
    expect(html).not.toContain("Nova integração");
  });
  it("cancels module loading before import when its host scope was disposed", async () => {
    const c = new AbortController();
    c.abort();
    await expect(loadTelemetryWorkspace({} as never, c.signal)).rejects.toThrow(
      "TELEMETRY_LOAD_CANCELLED",
    );
  });
});
