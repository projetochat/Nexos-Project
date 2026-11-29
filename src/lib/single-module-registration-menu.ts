import { menuItemId } from "./menu-item-id";
import type { MenuGroup, MenuItem } from "./menu-layout";
import type { RegistrationModules } from "./registration-catalog";
export function hasSingleRegistrationModule(modules: RegistrationModules) {
  return (
    ["chat", "tickets", "subscriptions", "telemetry"].filter(
      (key) => modules[key as keyof RegistrationModules] === true,
    ).length === 1
  );
}
/** Licensed products count independently of profile grants; Campaigns is part of Chat. */
export function singleModuleRegistrationMenu<T extends MenuItem>(
  groups: MenuGroup<T>[],
  modules: RegistrationModules,
  registrations: T[],
): MenuGroup<T>[] {
  if (!hasSingleRegistrationModule(modules)) return groups;
  const relocated = registrations;
  const ids = new Set(relocated.map(menuItemId));
  const result: MenuGroup<T>[] = [];
  const extras: T[] = [];
  for (const group of groups) {
    const items = group.items.filter(
      (item) => item.to !== "/cadastros" && !ids.has(menuItemId(item)),
    );
    if (group.title.trim().toLocaleLowerCase("pt-BR") === "cadastros") extras.push(...items);
    else if (items.length)
      result.push({
        ...group,
        title:
          modules.chat === true && group.title.trim().toLocaleLowerCase("pt-BR") === "chat"
            ? "Rotinas"
            : group.title,
        items,
      });
  }
  const seen = new Set<string>();
  const items = [...extras, ...relocated].filter((item) => {
    const id = menuItemId(item);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  if (modules.chat === true) {
    const contactsIndex = items.findIndex((item) => item.to === "/cadastros/contatos");
    const groupsIndex = items.findIndex((item) => item.to === "/cadastros/gerenciar-grupos");
    if (contactsIndex >= 0 && groupsIndex >= 0) {
      const [whatsappGroups] = items.splice(groupsIndex, 1);
      const insertionIndex = items.findIndex((item) => item.to === "/cadastros/contatos") + 1;
      items.splice(insertionIndex, 0, whatsappGroups);
    }
  }
  const connectionItems =
    modules.chat === true
      ? items
          .filter((item) =>
            ["/cadastros/instancias", "/cadastros/agentes-ia", "/cadastros/automacoes"].includes(
              item.to ?? "",
            ),
          )
          .sort((a, b) => {
            const order = [
              "/cadastros/instancias",
              "/cadastros/agentes-ia",
              "/cadastros/automacoes",
            ];
            return order.indexOf(a.to ?? "") - order.indexOf(b.to ?? "");
          })
      : [];
  const registrationItems = items.filter((item) => !connectionItems.includes(item));
  if (modules.chat === true) {
    const rank = (item: T) =>
      item.to === "/cadastros/atendentes" ? 1 : item.to === "/cadastros/perfis-acesso" ? 2 : 0;
    registrationItems.sort((a, b) => rank(a) - rank(b));
  }
  if (registrationItems.length) result.push({ title: "Cadastros", items: registrationItems });
  if (connectionItems.length) result.push({ title: "Conexões", items: connectionItems });
  return result;
}
