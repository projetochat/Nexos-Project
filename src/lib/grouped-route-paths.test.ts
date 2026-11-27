import { expectSourceContains } from "@/lib/testing/source-code-contract";
import { describe, it, expect } from "vitest";
import { GROUPED_ROUTE_PATHS, groupedRoutePath } from "./grouped-route-paths";
import { canAccessTenantRoute, isChatOnlyTenantRoute } from "./session";
import { canAccessCentralRoute } from "./central-module";
import { readFileSync } from "node:fs";
describe("URLs por agrupador", () => {
  it("preserva filhos e não duplica o nome do módulo", () => {
    expect(groupedRoutePath("/inbox/abc")).toBe("/chat/abc");
    expect(groupedRoutePath("/historico")).toBe("/chat/historico-conversas");
    for (const path of ["/chamados", "/assinaturas", "/chat", "/cadastros/clientes"])
      expect(groupedRoutePath(path)).toBe(path);
    expect(groupedRoutePath("/historico-extra")).toBe("/historico-extra");
  });
  it("mantém permissão e módulo nas URLs novas e antigas do Chat", () => {
    for (const path of ["/inbox", "/chat", "/chat/id"]) {
      expect(canAccessTenantRoute(path, ["conversations.read"], { chat: true })).toBe(true);
      expect(canAccessTenantRoute(path, [], { chat: true })).toBe(false);
      expect(canAccessTenantRoute(path, ["conversations.read"], { chat: false })).toBe(false);
      expect(isChatOnlyTenantRoute(path)).toBe(true);
    }
    expect(
      canAccessTenantRoute("/chat/historico-conversas", ["conversations.read"], { chat: true }),
    ).toBe(false);
    expect(
      canAccessTenantRoute("/chat/historico-conversas", ["history.read"], { chat: true }),
    ).toBe(true);
  });
  it("preserva o controle Central e distingue assinaturas operacionais", () => {
    const grants = ["central.access", "platform.subscriptions.read"];
    for (const path of ["/assinaturas", "/assinaturas/financeiro", "/admin/assinaturas"]) {
      expect(canAccessCentralRoute(path, grants)).toBe(true);
      expect(canAccessCentralRoute(path, ["platform.subscriptions.read"])).toBe(false);
      expect(canAccessCentralRoute(path, ["central.access"])).toBe(false);
      expect(canAccessCentralRoute(path, grants, "customer_portal")).toBe(false);
    }
    expect(
      canAccessTenantRoute("/assinaturas/produtos", ["commercial.products.read"], {
        subscriptions: true,
      }),
    ).toBe(false);
    expect(
      canAccessTenantRoute("/assinaturas/produtos", ["central.access", "platform.plans.read"], {
        subscriptions: false,
      }),
    ).toBe(true);
  });
  it("mantém uma entrada Assinaturas e não a oculta para a raiz autorizada", () => {
    const source = readFileSync(new URL("./app-shell-menu.ts", import.meta.url), "utf8");
    const group = source.slice(
      source.indexOf('title: "Assinaturas"'),
      source.indexOf("const customerPortalGroups"),
    );
    expect(group.match(/to: "\/assinaturas", label: "Assinaturas"/g)).toHaveLength(1);
    expectSourceContains(source, 'if (item.to === "/assinaturas" && canAccessCentralRoute', false);
  });
  it("mantém redirecionamentos com a busca original e telas canônicas registradas", () => {
    for (const [before, after] of Object.entries(GROUPED_ROUTE_PATHS)) {
      const name =
        before === "/configuracoes/plataforma"
          ? "configuracoes_.plataforma.tsx"
          : before.slice(1).replaceAll("/", ".") + ".tsx";
      const source = readFileSync(new URL("../routes/" + name, import.meta.url), "utf8");
      expectSourceContains(source, "location.searchStr");
      expectSourceContains(source, JSON.stringify(after));
    }
    const generated = readFileSync(new URL("../routeTree.gen.ts", import.meta.url), "utf8");
    for (const path of Object.values(GROUPED_ROUTE_PATHS))
      expectSourceContains(generated, "'" + path + "'");
  });
});
