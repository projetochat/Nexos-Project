import { expectSourceContains } from "@/lib/testing/source-code-contract";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isCurrentAdminNavRoute } from "../lib/admin-route";

const shellLayout = readFileSync(
  new URL("./trixus-library/shell-layout.ts", import.meta.url),
  "utf8",
);
const source = readFileSync(new URL("./admin-shell.tsx", import.meta.url), "utf8");

describe("Platform admin shell stability", () => {
  it("recognizes the current route without treating child pages as the same destination", () => {
    expect(isCurrentAdminNavRoute("/admin", "/admin")).toBe(true);
    expect(isCurrentAdminNavRoute("/admin/", "/admin")).toBe(true);
    expect(isCurrentAdminNavRoute("/admin/tenants", "/admin/tenants")).toBe(true);
    expect(isCurrentAdminNavRoute("/admin/tenants/tenant-a", "/admin/tenants")).toBe(false);
  });

  it("usa um ícone de pacote comercial no menu Planos sem alterar sua posição", () => {
    const clients = source.indexOf('{ to: "/cadastros/clientes", label: "Clientes"');
    const plans = source.indexOf('{ to: "/assinaturas/planos", label: "Planos", icon: Package }');
    const subscriptions = source.indexOf('{ to: "/assinaturas", label: "Assinaturas"');

    expectSourceContains(source, "Package,");
    expectSourceContains(
      source,
      '{ to: "/assinaturas/planos", label: "Planos", icon: Sparkles }',
      false,
    );
    expect(plans).toBeGreaterThan(clients);
    expect(plans).toBeLessThan(subscriptions);
  });

  it("keeps the desktop sidebar in the viewport with a fixed system footer", () => {
    expectSourceContains(source, "hidden h-dvh shrink-0 self-start");
    expectSourceContains(source, "lg:sticky lg:top-0");
    expectSourceContains(source, "className={`shrink-0 border-t border-border py-3");
    expectSourceContains(source, "min-h-0 flex-1 overflow-y-auto overflow-x-hidden");
  });

  it("stabilizes mobile navigation and restores global scroll styles", () => {
    expectSourceContains(source, 'document.body.style.overflow = "hidden"');
    expectSourceContains(source, 'document.documentElement.style.overscrollBehavior = "none"');
    expectSourceContains(source, "document.body.style.overflow = previousBodyOverflow");
    expectSourceContains(
      source,
      'if (isCurrentAdminNavRoute(pathname, item.to) && origin === "sidebar") event.preventDefault()',
    );
    expectSourceContains(source, "onNavigate={closeFromNavigation}");
  });

  it("uses a bounded main scroll area instead of scrolling the whole shell", () => {
    expectSourceContains(
      source,
      'className="flex h-dvh overflow-hidden bg-background text-foreground"',
    );
    expectSourceContains(source, "className={SHELL_SCROLL_CONTENT_CLASS}");
    expectSourceContains(shellLayout, "min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain");
    expectSourceContains(shellLayout, "flex-col overflow-clip");
  });

  it("places the Platform password action between theme and logout and uses the official modal", () => {
    const theme = source.indexOf("<ThemeModeMenuItem />");
    const password = source.indexOf('<KeyRound className="h-4 w-4" /> Alterar senha');
    const logout = source.indexOf('<LogOut className="h-4 w-4" /> Sair da plataforma');
    expect(theme).toBeGreaterThan(-1);
    expect(password).toBeGreaterThan(theme);
    expect(logout).toBeGreaterThan(password);
    expectSourceContains(source, 'title="Alterar senha"');
    expectSourceContains(source, 'aria-label={visible ? "Ocultar senha" : "Mostrar senha"}');
    expectSourceContains(source, "platformApi.changeOwnPassword");
    expectSourceContains(source, "clearTrixusApiSession()");
  });
});
