import { it, expect } from "vitest";
import { singleModuleRegistrationMenu } from "./single-module-registration-menu";
import { registrationGroups } from "./registration-catalog";
const groups = [
  {
    title: "Chat",
    items: [
      { to: "/chat", label: "Chat" },
      { to: "/cadastros/contatos", label: "Contatos" },
    ],
  },
  { title: "Cadastros", items: [{ to: "/cadastros", label: "Cadastros" }] },
];
it("expande cadastros em um único agrupador final e remove atalhos duplicados", () => {
  const regs = [
    { to: "/cadastros/clientes", label: "Clientes" },
    { to: "/cadastros/contatos", label: "Contatos" },
  ];
  expect(
    singleModuleRegistrationMenu(
      groups,
      { chat: true, tickets: false, subscriptions: false },
      regs,
    ),
  ).toEqual([
    { title: "Rotinas", items: [{ to: "/chat", label: "Chat" }] },
    { title: "Cadastros", items: regs },
  ]);
  expect(groups[0].items).toHaveLength(2);
});
it.each([{ chat: true, campaigns: true }, { tickets: true }, { subscriptions: true }])(
  "aplica para um produto e não conta Campanhas como módulo independente %j",
  (modules) => {
    const result = singleModuleRegistrationMenu(groups, modules, [
      { to: "/cadastros/clientes", label: "Clientes" },
    ]);
    expect(result.at(-1)?.items).toEqual([{ to: "/cadastros/clientes", label: "Clientes" }]);
    expect(result.flatMap((g) => g.items).some((i) => i.to === "/cadastros")).toBe(false);
  },
);
it("mantém o menu configurado para vários módulos ou licenciamento pendente", () => {
  for (const modules of [
    {},
    { chat: true, tickets: true },
    { chat: true, tickets: true, subscriptions: true },
  ])
    expect(singleModuleRegistrationMenu(groups, modules, [])).toBe(groups);
});
it("exibe somente cadastros permitidos pelo perfil e pelo módulo", () => {
  const modules = { tickets: true, chat: false, subscriptions: false };
  const regs = registrationGroups(["contacts.read"], modules).flatMap((g) =>
    g.entries.map((e) => ({ to: e.to, label: e.title, search: e.search })),
  );
  const result = singleModuleRegistrationMenu(groups, modules, regs);
  const cadastros = result.find((g) => g.title === "Cadastros")!;
  expect(cadastros.items.map((i) => i.label)).toContain("Clientes");
  expect(cadastros.items.map((i) => i.label)).not.toContain("Usuários/Atendentes");
  expect(cadastros.items.map((i) => i.label)).not.toContain("Instâncias");
});

it("move também Gerenciar Grupos ao agrupador final com um único módulo", () => {
  const item = { to: "/cadastros/gerenciar-grupos", label: "Gerenciar Grupos" };
  const result = singleModuleRegistrationMenu(
    [{ title: "Chat", items: [{ to: "/chat", label: "Chat" }, item] }],
    { chat: true },
    [item, { to: "/cadastros/clientes", label: "Clientes" }],
  );
  expect(result.find((g) => g.title === "Rotinas")?.items).not.toContainEqual(item);
  expect(result.find((g) => g.title === "Cadastros")?.items).toContainEqual(item);
});

it("posiciona Gerenciar Grupos imediatamente depois de Contatos quando somente Chat está habilitado", () => {
  const regs = [
    { to: "/cadastros/gerenciar-grupos", label: "Gerenciar Grupos" },
    { to: "/cadastros/etiquetas", label: "Etiquetas" },
    { to: "/cadastros/contatos", label: "Contatos" },
    { to: "/cadastros/perfis-acesso", label: "Perfis" },
  ];
  const result = singleModuleRegistrationMenu(groups, { chat: true, campaigns: true }, regs);
  expect(result.at(-1)?.items.map((i) => i.to)).toEqual([
    "/cadastros/etiquetas",
    "/cadastros/contatos",
    "/cadastros/gerenciar-grupos",
    "/cadastros/perfis-acesso",
  ]);
  expect(regs[0].to).toBe("/cadastros/gerenciar-grupos");
});

it("separa Instâncias e Agente de IA em Conexões no final somente para Chat exclusivo", () => {
  const regs = [
    { to: "/cadastros/agentes-ia", label: "Agente de IA" },
    { to: "/cadastros/contatos", label: "Contatos" },
    { to: "/cadastros/instancias", label: "Instâncias" },
  ];
  const result = singleModuleRegistrationMenu(groups, { chat: true }, regs);
  expect(result.at(-1)).toEqual({ title: "Conexões", items: [regs[2], regs[0]] });
  expect(result.at(-2)).toEqual({ title: "Cadastros", items: [regs[1]] });
  expect(singleModuleRegistrationMenu(groups, { chat: true, tickets: true }, regs)).toBe(groups);
});
it("deixa Atendentes e Perfis de Acesso no final de Cadastros para Chat exclusivo", () => {
  const regs = [
    { to: "/cadastros/perfis-acesso", label: "Perfis de Acesso" },
    { to: "/cadastros/atendentes", label: "Atendentes" },
    { to: "/cadastros/contatos", label: "Contatos" },
    { to: "/cadastros/gerenciar-grupos", label: "Gerenciar Grupos" },
    { to: "/cadastros/etiquetas", label: "Etiquetas" },
    { to: "/cadastros/instancias", label: "Instâncias" },
  ];
  const result = singleModuleRegistrationMenu(groups, { chat: true }, regs);
  expect(result.find((g) => g.title === "Cadastros")?.items.map((i) => i.to)).toEqual([
    "/cadastros/contatos",
    "/cadastros/gerenciar-grupos",
    "/cadastros/etiquetas",
    "/cadastros/atendentes",
    "/cadastros/perfis-acesso",
  ]);
  expect(result.at(-1)?.title).toBe("Conexões");
});
it("move Automações para a última posição de Conexões no Chat exclusivo", () => {
  const regs = [
    { to: "/cadastros/automacoes", label: "Automações" },
    { to: "/cadastros/agentes-ia", label: "Agente de IA" },
    { to: "/cadastros/contatos", label: "Contatos" },
    { to: "/cadastros/instancias", label: "Instâncias" },
  ];
  const result = singleModuleRegistrationMenu(groups, { chat: true }, regs);
  expect(result.at(-1)).toEqual({ title: "Conexões", items: [regs[3], regs[1], regs[0]] });
  expect(result.find((g) => g.title === "Cadastros")?.items).toEqual([regs[2]]);
});
