import { describe, it, expect } from "vitest";
import {
  applyMenuLayout,
  defaultMenuLayout,
  menuEditorLayout,
  moveMenuItem,
  parseMenuLayout,
  type MenuItem,
} from "./menu-layout";
const a: MenuItem = { to: "/chat", label: "Chat" },
  b: MenuItem = { to: "/cadastros/contatos", label: "Contatos" },
  c: MenuItem = { to: "/cadastros/perfis-acesso", label: "Perfis" };
const defaults = [
  { title: "Chat", items: [a] },
  { title: "Cadastros", items: [b] },
];
describe("personalização do menu", () => {
  it("permite mover cadastro para outro módulo e mantém rota e query originais", () => {
    const l = moveMenuItem(defaultMenuLayout(defaults), b.to, "default:Chat", a.to);
    expect(applyMenuLayout(defaults, [a, b], l)).toEqual([{ title: "Chat", items: [b, a] }]);
    expect(moveMenuItem(l, b.to, "default:Chat", b.to)).toBe(l);
  });
  it("aceita telas autorizadas que não estavam na sidebar", () => {
    const l = moveMenuItem(defaultMenuLayout(defaults), c.to, "default:Chat");
    expect(applyMenuLayout(defaults, [a, b, c], l)[0].items).toEqual([a, c]);
  });
  it("filtra revogação, módulos e URLs injetadas antes de usar a organização salva", () => {
    const l = {
      groups: [
        { id: "custom", title: "Meus atalhos", items: [c.to, "https://evil.test", a.to, a.to] },
      ],
      hidden: [],
    };
    expect(applyMenuLayout(defaults, [b], l)).toEqual([{ title: "Cadastros", items: [b] }]);
    expect(applyMenuLayout(defaults, [a, b, c], l)[0].items).toEqual([c, a]);
  });
  it("restaura padrão e preserva novas entradas após personalização", () => {
    const pinned = [
      ...defaults,
      { title: "Chamados", items: [{ to: "/chamados", label: "Chamados" }] },
    ];
    expect(
      applyMenuLayout(
        pinned,
        pinned.flatMap((g) => g.items),
        null,
      ),
    ).toEqual(pinned);
    const l = defaultMenuLayout(defaults);
    l.groups[0].title = "Meu Chat";
    expect(
      applyMenuLayout(
        pinned,
        pinned.flatMap((g) => g.items),
        l,
      ).at(-1)?.title,
    ).toBe("Chamados");
  });
  it("oculta itens, preserva filtros de aba e rejeita configuração inválida", () => {
    const items = [
      {
        to: "/configuracoes/controle-numeracao",
        label: "Chat",
        search: { module: "CHAT" as const },
      },
      {
        to: "/configuracoes/controle-numeracao",
        label: "Chamados",
        search: { module: "TICKET" as const },
      },
    ];
    const l = defaultMenuLayout([{ title: "Números", items }]);
    l.hidden = [a.to];
    expect(applyMenuLayout(defaults, [a, b, ...items], l)[0].items).toEqual(items);
    expect(parseMenuLayout("garbage")).toBeNull();
    expect(
      parseMenuLayout(
        JSON.stringify({
          groups: [
            { id: "a", title: "Chat", items: [] },
            { id: "b", title: "chat", items: [] },
          ],
          hidden: [],
        }),
      ),
    ).toBeNull();
    expect(
      parseMenuLayout(
        JSON.stringify({ groups: [{ id: "a", title: "  ", items: [] }], hidden: [] }),
      ),
    ).toBeNull();
  });
});

it("reconcilia menu e editor quando um agrupador padrão foi renomeado", () => {
  const layout = defaultMenuLayout(defaults);
  layout.groups[0].title = "Favoritos";
  const newer = [{ title: "Chat", items: [a, c] }, defaults[1]];
  const edited = menuEditorLayout(layout, newer);
  expect(edited.groups[0].title).toBe("Favoritos");
  expect(edited.groups[0].items).toEqual([a.to, c.to]);
  expect(parseMenuLayout(JSON.stringify(edited))).not.toBeNull();
  expect(applyMenuLayout(newer, [a, b, c], layout)[0].items).toEqual([a, c]);
});
it("mantém o acesso a Cadastros mesmo em configuração antiga que o ocultava", () => {
  const defaults = [{ title: "Cadastros", items: [{ to: "/cadastros", label: "Cadastros" }] }];
  const layout = { groups: [], hidden: ["/cadastros"] };
  expect(applyMenuLayout(defaults, defaults[0].items, layout)).toEqual(defaults);
});

it("preserva posição e ocultação de Chat de configurações salvas antes da mudança de URL", () => {
  const parsed = parseMenuLayout(
    JSON.stringify({
      groups: [
        {
          id: "custom",
          title: "Meu grupo",
          items: ["/chat/inbox", "/chat/inbox?tab=leads", "/chat/inbox/id"],
        },
      ],
      hidden: ["/chat/inbox"],
    }),
  );
  expect(parsed).toEqual({
    groups: [{ id: "custom", title: "Meu grupo", items: ["/chat", "/chat?tab=leads", "/chat/id"] }],
    hidden: ["/chat"],
  });
});

it("insere Campanhas antes de Agendamentos ao atualizar um menu anterior sem esse atalho", () => {
  const items = [
    { to: "/chat", label: "Chat" },
    { to: "/chat/campanhas", label: "Campanhas" },
    { to: "/chat/agendamentos", label: "Agendamentos" },
  ];
  const old = {
    groups: [{ id: "default:Chat", title: "Chat", items: ["/chat", "/chat/agendamentos"] }],
    hidden: [],
  };
  const result = applyMenuLayout([{ title: "Chat", items }], items, old);
  expect(result[0].items.map((item) => item.to)).toEqual([
    "/chat",
    "/chat/campanhas",
    "/chat/agendamentos",
  ]);
  expect(old.groups[0].items).toEqual(["/chat", "/chat/agendamentos"]);
});
it("não acrescenta Campanhas quando não está no catálogo autorizado ou foi ocultada explicitamente", () => {
  const schedule = { to: "/chat/agendamentos", label: "Agendamentos" };
  const old = { groups: [{ id: "default:Chat", title: "Chat", items: [schedule.to] }], hidden: [] };
  expect(applyMenuLayout([{ title: "Chat", items: [schedule] }], [schedule], old)[0].items).toEqual(
    [schedule],
  );
  const campaign = { to: "/chat/campanhas", label: "Campanhas" };
  expect(
    applyMenuLayout([{ title: "Chat", items: [campaign, schedule] }], [campaign, schedule], {
      ...old,
      hidden: [campaign.to],
    })[0].items,
  ).toEqual([schedule]);
});
it("inclui o novo atalho no mesmo agrupador Rotinas da tenant Chat exclusiva", () => {
  const items = [
    { to: "/chat", label: "Chat" },
    { to: "/chat/campanhas", label: "Campanhas" },
    { to: "/chat/agendamentos", label: "Agendamentos" },
  ];
  const old = {
    groups: [{ id: "default:Rotinas", title: "Rotinas", items: ["/chat", "/chat/agendamentos"] }],
    hidden: [],
  };
  const result = applyMenuLayout([{ title: "Chat", items }], items, old);
  expect(result).toHaveLength(1);
  expect(result[0].title).toBe("Rotinas");
  expect(result[0].items.map((item) => item.to)).toEqual([
    "/chat",
    "/chat/campanhas",
    "/chat/agendamentos",
  ]);
});
