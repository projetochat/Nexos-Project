import { expect, it } from "vitest";
import { effectiveMenuEditorLayout } from "./menu-layout";
it("shows the real menu and retains inaccessible shared records and hidden choices", () => {
  const layout = {
    groups: [
      { id: "old-chat", title: "Chat", items: ["/chat", "/private"] },
      { id: "custom", title: "Personalizado", items: [] },
    ],
    hidden: ["/hidden"],
  };
  const result = effectiveMenuEditorLayout(layout, [
    { title: "Rotinas", items: [{ to: "/chat", label: "Chat" }] },
    { title: "Cadastros", items: [{ to: "/cadastros/contatos", label: "Contatos" }] },
  ]);
  expect(result.groups[0]).toMatchObject({ title: "Rotinas", items: ["/chat"] });
  expect(result.groups[1]).toMatchObject({ title: "Cadastros", items: ["/cadastros/contatos"] });
  expect(result.groups.find((g) => g.id === "old-chat")?.items).toEqual(["/private"]);
  expect(result.groups.find((g) => g.id === "custom")).toBeTruthy();
  expect(result.hidden).toEqual(["/hidden"]);
  expect(layout.groups[0].items).toEqual(["/chat", "/private"]);
});
it("preserves group identity without duplicating it and supplies the current sidebar by default", () => {
  const effective = [{ title: "Chat", items: [{ to: "/chat", label: "Chat" }] }];
  expect(effectiveMenuEditorLayout(null, effective)).toEqual({
    groups: [{ id: "default:Chat", title: "Chat", items: ["/chat"] }],
    hidden: [],
  });
  const result = effectiveMenuEditorLayout(
    { groups: [{ id: "stable", title: "Chat", items: ["/chat", "/private"] }], hidden: [] },
    effective,
  );
  expect(result.groups).toEqual([{ id: "stable", title: "Chat", items: ["/chat", "/private"] }]);
});
it("loads all routine screens first even when the previous editor snapshot had an empty routine group", () => {
  const saved = {
    groups: [
      { id: "c", title: "Cadastros", items: ["/cadastros/contatos"] },
      { id: "x", title: "Conexões", items: ["/cadastros/instancias"] },
      { id: "r", title: "Rotinas", items: [] },
    ],
    hidden: [],
  };
  const result = effectiveMenuEditorLayout(saved, [
    {
      title: "Rotinas",
      items: [
        { to: "/chat", label: "Chat" },
        { to: "/chat/historico-conversas", label: "Histórico de Conversas" },
        { to: "/chat/agendamentos", label: "Agendamentos" },
      ],
    },
    { title: "Cadastros", items: [{ to: "/cadastros/contatos", label: "Contatos" }] },
    { title: "Conexões", items: [{ to: "/cadastros/instancias", label: "Instâncias" }] },
  ]);
  expect(result.groups.map((g) => g.title)).toEqual(["Rotinas", "Cadastros", "Conexões"]);
  expect(result.groups[0].items).toEqual([
    "/chat",
    "/chat/historico-conversas",
    "/chat/agendamentos",
  ]);
  expect(result.groups[0].id).toBe("r");
});
