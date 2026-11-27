// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { FinancialDetailView } from "./detail-view";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
it("preserves the entry currency and shows all reference fields without inventing missing values or writes", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const onDownload = vi.fn();
  try {
    await React.act(async () =>
      root.render(
        <FinancialDetailView
          onClose={() => {}}
          onDownload={onDownload}
          value={{
            number: "LAN-1",
            audit: {
              createdAt: "2026-11-13T15:20:00Z",
              updatedAt: "2026-11-16T23:59:00Z",
              createdBy: "Criador exemplo",
              updatedBy: "Editor exemplo",
            },
            customer: "Example",
            nature: "EXPENSE",
            category: "Aluguel",
            currency: "USD",
            issuedAt: "2026-11-16",
            dueAt: "2026-11-23",
            competence: "2026-11",
            status: "OPEN",
            subtotal: 12345,
            discount: 0,
            total: 12345,
            history: [
              { id: "released", label: "Liberação registrada", at: "2026-11-16T13:00:00Z" },
              { id: "event", label: "Criação registrada", at: "2026-11-16T12:00:00Z" },
            ],
          }}
        />,
      ),
    );
    expect(document.body.textContent).toContain("Nro. Doc:");
    expect(document.body.textContent).toContain("Criador exemplo");
    expect(document.body.textContent).toContain("Editor exemplo");
    expect(document.body.textContent).toContain("Criado em");
    expect(document.body.textContent).toContain("Editado em");
    expect(document.body.textContent).toContain("US$");
    expect(document.body.textContent).not.toContain("R$");
    expect(document.body.textContent).toContain("Despesa");
    expect(document.body.textContent).not.toContain("Anexos");
    expect(document.body.textContent).toContain("Projeto");
    expect(document.body.textContent).not.toContain("Descrição interna");
    expect(document.body.textContent).toContain("Tags");
    expect(document.body.textContent).toContain("Juros");
    expect(document.body.textContent).toContain("Multa");
    expect(document.body.textContent).toContain("Não informado");
    expect(onDownload).not.toHaveBeenCalled();
    expect(document.body.textContent!.indexOf("Criação registrada")).toBeLessThan(
      document.body.textContent!.indexOf("Liberação registrada"),
    );
  } finally {
    await React.act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
