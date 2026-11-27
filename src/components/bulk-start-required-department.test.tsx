// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { it, expect, vi } from "vitest";
const api = vi.hoisted(() => ({ bulkOptions: vi.fn(), bulkStart: vi.fn() }));
vi.mock("@/lib/trixus-api", () => ({ conversationApi: api }));
import { BulkConversationActionModal } from "./bulk-conversation-action-modal";
it.each([true, false])(
  "requires explicit Department only without a valid default (%s)",
  async (required) => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    api.bulkOptions.mockResolvedValue({
      counts: { ativas: 0, standby: 0, fila: 0, leads: 2 },
      departments: [{ id: "dep", name: "Comercial" }],
      agents: [],
      departmentRequired: required,
    });
    api.bulkStart.mockReset();
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    try {
      await act(async () =>
        root.render(
          <QueryClientProvider client={client}>
            <BulkConversationActionModal
              action="start"
              selection={{}}
              queues={[{ id: "leads", label: "Leads" }]}
              onClose={() => {}}
              onSuccess={() => {}}
            />
          </QueryClientProvider>,
        ),
      );
      await act(async () => {
        await vi.waitFor(() => expect(document.body.textContent).toContain("Leads (2)"));
      });
      await act(async () => {
        (document.querySelectorAll('[role="switch"]')[1] as HTMLButtonElement).click();
      });
      await act(async () => {
        await vi.waitFor(() =>
          expect(
            (document.querySelector("select") as HTMLSelectElement)?.getAttribute("aria-required"),
          ).toBe(String(required)),
        );
      });
      const confirm = Array.from(document.querySelectorAll("button")).find(
        (b) => b.textContent === "Confirmar",
      )!;
      await act(async () => confirm.click());
      if (required) {
        expect(document.body.textContent).not.toContain("Iniciar conversas?");
        expect(document.querySelector("select")?.getAttribute("aria-invalid")).toBe("true");
        expect(api.bulkStart).not.toHaveBeenCalled();
      } else expect(document.body.textContent).toContain("Iniciar conversas?");
    } finally {
      await act(async () => root.unmount());
      host.remove();
      client.clear();
    }
  },
);
