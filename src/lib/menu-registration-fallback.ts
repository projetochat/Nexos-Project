import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import { REGISTRATION_GROUPS, type registrationGroups } from "./registration-catalog";
import type { MenuGroup, MenuItem, MenuLayout } from "./menu-layout";
import { menuItemId } from "./menu-item-id";
/** Caller supplies the default menu AFTER permission/module filtering, never raw stored URLs. */
export function registrationGroupsWithMenuFallback(
  groups: ReturnType<typeof registrationGroups>,
  authorizedMenu: MenuGroup<MenuItem>[],
  layout: MenuLayout | null,
  query = "",
) {
  const result = groups.map((group) => ({ ...group, entries: [...group.entries] }));
  const existing = new Set(REGISTRATION_GROUPS.flatMap((group) => group.entries.map(menuItemId)));
  const hidden = new Set(layout?.hidden ?? []);
  const ids: Record<string, string> = {
    Chat: "chat",
    Chamados: "tickets",
    Assinaturas: "subscriptions",
    Cadastros: "general",
  };
  for (const source of authorizedMenu) {
    const definition = REGISTRATION_GROUPS.find((group) => group.id === ids[source.title]);
    if (!definition) continue;
    for (const item of source.items) {
      // Estes contextos foram movidos explicitamente para Configurações.
      if (
        item.to.startsWith("/configuracoes") ||
        ["/cadastros/empresa", "/cadastros/padrao-cadastros"].includes(item.to) ||
        (item.to === "/configuracoes/controle-numeracao" && item.search?.module === "TICKET")
      )
        continue;
      const id = menuItemId(item);
      if (!hidden.has(id) || existing.has(id) || item.to === "/cadastros") continue;
      let target = result.find((group) => group.id === definition.id);
      if (!target) {
        target = { ...definition, entries: [] };
        result.push(target);
      }
      target.entries.push({
        to: item.to,
        search: item.search,
        title: item.label,
        description: `Acesse ${item.label.toLocaleLowerCase()}.`,
        icon: definition.icon,
        permissions: [],
      });
      existing.add(id);
    }
  }
  const normalize = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase()
      .trim();
  const term = normalize(query);
  return result
    .map((group) => ({
      ...group,
      entries: group.entries.filter(
        (entry) =>
          !term ||
          searchTextMatches(normalize(`${group.title} ${entry.title} ${entry.description}`), term),
      ),
    }))
    .filter((group) => group.entries.length)
    .sort(
      (a, b) =>
        REGISTRATION_GROUPS.findIndex((g) => g.id === a.id) -
        REGISTRATION_GROUPS.findIndex((g) => g.id === b.id),
    );
}
