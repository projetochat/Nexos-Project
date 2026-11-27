import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ticketsManifest, loadTicketsWorkspace } from "./workspace";
describe("tickets UI ownership", () => {
  it("preserves host registration and all public URLs while exporting compatibility adapters", () => {
    const route = readFileSync(new URL("../../routes/chamados.tsx", import.meta.url), "utf8");
    const portal = readFileSync(
      new URL("../../routes/portal-cliente_.chamados.tsx", import.meta.url),
      "utf8",
    );
    const page = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
    expect(route).toContain('createFileRoute("/chamados")');
    expect(route).toContain('export { ChamadosPage, TicketEditor } from "@/modules/tickets/page"');
    expect(portal).toContain('createFileRoute("/portal-cliente_/chamados")');
    const dashboardRoute = readFileSync(
      new URL("../../routes/portal-cliente_.dashboard.tsx", import.meta.url),
      "utf8",
    );
    expect(dashboardRoute).toContain('createFileRoute("/portal-cliente_/dashboard")');
    expect(dashboardRoute).toContain("@/modules/tickets/portal-dashboard");
    expect(page).not.toContain("createFileRoute");
    expect(ticketsManifest.routes).toEqual([
      "/chamados",
      "/portal-cliente/chamados",
      "/portal-cliente/dashboard",
    ]);
  });
  it("refuses cancelled loading before importing a workspace", async () => {
    const abort = new AbortController();
    abort.abort();
    await expect(loadTicketsWorkspace({} as never, abort.signal)).rejects.toThrow(
      "TICKETS_LOAD_CANCELLED",
    );
  });
});
