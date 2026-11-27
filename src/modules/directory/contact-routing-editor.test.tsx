// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
const result = vi.hoisted(() => ({
  data: {
    preferredMembershipId: "original",
    version: 4,
    members: [
      { id: "original", name: "Original" },
      { id: "selected", name: "Selecionado" },
    ],
  },
  isPending: false,
  isError: false,
}));
vi.mock("@tanstack/react-query", () => ({ useQuery: () => result }));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (selector: (state: { user: { empresaId: string } }) => unknown) =>
    selector({ user: { empresaId: "tenant" } }),
}));
vi.mock("@/lib/trixus-api", () => ({ crmApi: { contactRouting: vi.fn() } }));
vi.mock("@/components/trixus-library", () => ({
  Select: (props: React.SelectHTMLAttributes<HTMLSelectElement>) => <select {...props} />,
}));
vi.mock("@/components/info-tooltip", () => ({
  InfoTooltip: ({ label, children }: { label: string; children: string }) => (
    <button title={children}>{label}</button>
  ),
}));
import { ContactRoutingEditor } from "./contact-routing-editor";
describe("preferred attendant field", () => {
  it("restores the unsaved selection when returning from another contact tab", async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const host = document.createElement("div");
    document.body.append(host);
    let root = createRoot(host);
    const changed = vi.fn();
    await act(async () =>
      root.render(<ContactRoutingEditor contactId="contact" onChange={changed} />),
    );
    const select = host.querySelector("select")!;
    await act(async () => {
      select.value = "selected";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(changed.mock.calls[0][0].preferredMembershipId).toBe("selected");
    const draft = changed.mock.calls[0][0];
    await act(async () => root.unmount());
    root = createRoot(host);
    await act(async () =>
      root.render(
        <ContactRoutingEditor contactId="contact" initialDraft={draft} onChange={changed} />,
      ),
    );
    expect(host.querySelector("select")!.value).toBe("selected");
    expect(host.textContent).not.toContain("Regras de atendimento");
    expect(host.querySelector("label")?.htmlFor).toBe(host.querySelector("select")?.id);
    await act(async () => root.unmount());
    host.remove();
  });
});
