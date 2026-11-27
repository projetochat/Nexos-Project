// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { UnifiedAdminShellFrame, UnifiedDashboardTabs } from "./unified-admin-shell-frame";
import type { UnifiedOperationalContext } from "@/lib/unified-admin-navigation";

const central = { id: "central-a", nome: "Equipe Trixus", role: "super_admin" as const };
const operational: UnifiedOperationalContext = {
  userId: "central-a",
  tenantId: "root-a",
  tenantName: "TRIXUS",
  membershipId: "membership-a",
  permissions: ["contacts.read", "conversations.read", "tickets.read", "connections.read"],
  modules: { chat: false, tickets: false, campaigns: false },
};
let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Network forbidden in frame test");
    }),
  );
});
afterEach(() => {
  React.act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
it.each([
  { enabled: false, centralSession: central, operationalContext: operational },
  {
    enabled: true,
    centralSession: { ...central, role: "admin" as const },
    operationalContext: operational,
  },
  { enabled: true, centralSession: central, operationalContext: null },
  {
    enabled: true,
    centralSession: central,
    operationalContext: { ...operational, userId: "another-user" },
  },
])("does not mount unified content outside both explicit contexts: %o", async (props) => {
  const mount = vi.fn();
  function Protected() {
    mount();
    return <div>Protected content</div>;
  }
  await React.act(async () =>
    root.render(
      <UnifiedAdminShellFrame
        {...props}
        pathname="/admin"
        onNavigate={vi.fn()}
        headerActions={null}
      >
        <Protected />
      </UnifiedAdminShellFrame>,
    ),
  );
  expect(mount).not.toHaveBeenCalled();
  expect(document.querySelector("[data-unified-admin-frame]")).toBeNull();
});
it("keeps central URLs and shared Customers while filtering operational modules", async () => {
  const onNavigate = vi.fn();
  await React.act(async () =>
    root.render(
      <UnifiedAdminShellFrame
        enabled
        centralSession={central}
        operationalContext={operational}
        pathname="/assinaturas/planos"
        onNavigate={onNavigate}
        headerActions={<button>Conta central</button>}
      >
        <div>Plans</div>
      </UnifiedAdminShellFrame>,
    ),
  );
  expect(document.body.textContent).toContain("Controle de Assinaturas");
  expect(document.querySelector('a[href="/cadastros/clientes"]')).toBeTruthy();
  expect(document.querySelector('a[href="/inbox"]')).toBeNull();
  expect(document.querySelector('a[href="/chamados"]')).toBeNull();
  expect(document.querySelector('a[href="/instancias"]')).toBeNull();
  const plans = document.querySelector<HTMLAnchorElement>('a[href="/assinaturas/planos"]')!;
  expect(plans.getAttribute("aria-current")).toBe("page");
  await React.act(async () => plans.click());
  expect(onNavigate).toHaveBeenCalledWith("/assinaturas/planos");
  expect(document.body.textContent).toContain("Conta central");
  expect(document.querySelector("main")?.className).toContain("overflow-y-auto");
});
it("opens accessible mobile navigation and closes it after choosing a destination", async () => {
  const onNavigate = vi.fn();
  await React.act(async () =>
    root.render(
      <UnifiedAdminShellFrame
        enabled
        centralSession={central}
        operationalContext={operational}
        pathname="/admin"
        onNavigate={onNavigate}
        headerActions={null}
      >
        Dashboard
      </UnifiedAdminShellFrame>,
    ),
  );
  await React.act(async () =>
    document.querySelector<HTMLButtonElement>('[aria-label="Abrir menu"]')!.click(),
  );
  const nav = document.querySelector('[aria-label="Navegação unificada mobile"]');
  expect(nav).toBeTruthy();
  await React.act(async () =>
    nav!.querySelector<HTMLAnchorElement>('a[href="/cadastros/assinaturas-produtos"]')!.click(),
  );
  expect(onNavigate).toHaveBeenCalledWith("/cadastros/assinaturas-produtos");
  expect(document.querySelector('[aria-label="Navegação unificada mobile"]')).toBeNull();
});
it("emits a dashboard context selection without requesting or mounting data from either authority", async () => {
  const onChange = vi.fn();
  await React.act(async () =>
    root.render(
      <UnifiedDashboardTabs
        enabled
        centralSession={central}
        operationalContext={operational}
        value="platform"
        onChange={onChange}
      />,
    ),
  );
  const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  expect(tabs).toHaveLength(2);
  expect(tabs[1].getAttribute("aria-selected")).toBe("true");
  await React.act(async () => tabs[0].click());
  expect(onChange).toHaveBeenCalledWith("general");
});
