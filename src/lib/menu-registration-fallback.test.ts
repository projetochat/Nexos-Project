import { it, expect } from "vitest";
import { registrationGroups } from "./registration-catalog";
import { registrationGroupsWithMenuFallback } from "./menu-registration-fallback";
const menu = [
  { title: "Chat", items: [{ to: "/chat/historico-conversas", label: "Histórico de Conversas" }] },
];
const hidden = {
  groups: [{ id: "custom", title: "Outro grupo", items: [] }],
  hidden: ["/chat/historico-conversas", "/admin/arbitrary"],
};
it("mantém tela retirada da sidebar no agrupador de origem em Cadastros", () => {
  const result = registrationGroupsWithMenuFallback([], menu, hidden);
  expect(result[0].id).toBe("chat");
  expect(result[0].entries[0].to).toBe("/chat/historico-conversas");
  expect(result[0].entries[0].title).toBe("Histórico de Conversas");
});
it("não inventa atalhos a partir de URLs salvas e retira acesso revogado", () => {
  expect(registrationGroupsWithMenuFallback([], [], hidden)).toEqual([]);
  expect(registrationGroupsWithMenuFallback([], menu, null)).toEqual([]);
});
it("não duplica cadastros que já existem e preserva busca e parâmetros", () => {
  const groups = registrationGroups(["contacts.read"], {});
  const defaults = [
    { title: "Assinaturas", items: [{ to: "/cadastros/clientes", label: "Clientes" }] },
  ];
  const result = registrationGroupsWithMenuFallback(groups, defaults, {
    groups: [],
    hidden: ["/cadastros/clientes"],
  });
  expect(
    result.flatMap((g) => g.entries).filter((e) => e.to === "/cadastros/clientes"),
  ).toHaveLength(1);
  expect(result[0].id).toBe("general");
  expect(registrationGroupsWithMenuFallback([], menu, hidden, "histórico")[0].entries).toHaveLength(
    1,
  );
  expect(registrationGroupsWithMenuFallback([], menu, hidden, "sem resultado")).toEqual([]);
});
it("preserva acesso à casca de Cadastros sem conceder acesso às telas internas", async () => {
  const { canAccessTenantRoute } = await import("./session");
  expect(canAccessTenantRoute("/cadastros", ["history.read"], { chat: true })).toBe(true);
  expect(canAccessTenantRoute("/cadastros", ["history.read"], { chat: false })).toBe(false);
  expect(canAccessTenantRoute("/cadastros/clientes", ["history.read"], { chat: true })).toBe(false);
  expect(canAccessTenantRoute("/cadastros", [], { chat: true, tickets: true })).toBe(false);
});
