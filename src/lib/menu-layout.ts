import { screenContextTarget } from "./screen-context-paths";
import { menuItemId } from "./menu-item-id";
export type MenuLayout = {
  groups: { id: string; title: string; items: string[] }[];
  hidden: string[];
};
export type MenuItem = {
  to: string;
  label: string;
  search?: { tab?: "products" | "plans"; module?: "CHAT" | "TICKET" };
};
export type MenuGroup<T extends MenuItem = MenuItem> = { title: string; items: T[] };
export function defaultMenuLayout(groups: MenuGroup[]): MenuLayout {
  return {
    groups: groups.map((group) => ({
      id: "default:" + group.title,
      title: group.title,
      items: group.items.map(menuItemId),
    })),
    hidden: [],
  };
}
function canonicalSavedMenuId(id: string) {
  for (const old of ["/clientes", "/admin/empresas", "/atendimento/clientes"]) {
    if (id === old || id.startsWith(old + "?")) return "/cadastros/clientes" + id.slice(old.length);
  }
  if (id === "/chat/inbox" || id.startsWith("/chat/inbox/") || id.startsWith("/chat/inbox?"))
    return "/chat" + id.slice("/chat/inbox".length);
  const [path, query] = id.split("?");
  const target = screenContextTarget(path, Object.fromEntries(new URLSearchParams(query ?? "")));
  const suffix = new URLSearchParams(
    Object.entries(target.search).filter(([, value]) => value !== undefined) as [string, string][],
  ).toString();
  return target.to + (suffix ? "?" + suffix : "");
}
export function parseMenuLayout(raw: string): MenuLayout | null {
  try {
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== "object") return null;
    const { groups, hidden } = data as Partial<MenuLayout>;
    if (
      !Array.isArray(groups) ||
      groups.length > 40 ||
      !Array.isArray(hidden) ||
      hidden.length > 300
    )
      return null;
    const groupIds = new Set<string>();
    const titles = new Set<string>();
    for (const group of groups) {
      if (
        !group ||
        typeof group.id !== "string" ||
        !group.id ||
        group.id.length > 150 ||
        groupIds.has(group.id) ||
        typeof group.title !== "string" ||
        !group.title.trim() ||
        group.title.length > 60 ||
        !Array.isArray(group.items) ||
        group.items.length > 300 ||
        group.items.some((id) => typeof id !== "string" || id.length > 512)
      )
        return null;
      if (titles.has(group.title.trim().toLocaleLowerCase())) return null;
      titles.add(group.title.trim().toLocaleLowerCase());
      groupIds.add(group.id);
    }
    if (hidden.some((id) => typeof id !== "string" || id.length > 512)) return null;
    return {
      groups: groups.map((g) => ({
        id: g.id,
        title: g.title.trim(),
        items: [...new Set(g.items.map(canonicalSavedMenuId))],
      })),
      hidden: [...new Set(hidden.map(canonicalSavedMenuId))],
    };
  } catch {
    return null;
  }
}
/** Resolve only from the current authorized registry; never trust stored destinations or grants. */
export function applyMenuLayout<T extends MenuItem>(
  defaults: MenuGroup<T>[],
  available: T[],
  layout: MenuLayout | null,
): MenuGroup<T>[] {
  if (!layout) return defaults;
  const effective = menuEditorLayout(layout, defaults);
  const registry = new Map(available.map((item) => [menuItemId(item), item]));
  const seen = new Set<string>(),
    hidden = new Set(effective.hidden);
  const result = effective.groups.map((group) => ({
    title: group.title,
    items: group.items.flatMap((id) => {
      const item = registry.get(id);
      if (!item || seen.has(id) || hidden.has(id)) return [];
      seen.add(id);
      return [item];
    }),
  }));
  return result.filter((group) => group.items.length);
}
export function moveMenuItem(
  layout: MenuLayout,
  item: string,
  target: string,
  before?: string,
): MenuLayout {
  if (before === item) return layout;
  if (!layout.groups.some((group) => group.id === target)) return layout;
  const groups = layout.groups.map((group) => ({
    ...group,
    items: group.items.filter((id) => id !== item),
  }));
  const destination = groups.find((group) => group.id === target)!;
  const index = before ? destination.items.indexOf(before) : -1;
  destination.items.splice(index < 0 ? destination.items.length : index, 0, item);
  return { groups, hidden: layout.hidden.filter((id) => id !== item) };
}

/** Include newer default entries in the editor while preserving empty/custom groups and hidden choices. */
export function menuEditorLayout(layout: MenuLayout | null, defaults: MenuGroup[]): MenuLayout {
  if (!layout) return defaultMenuLayout(defaults);
  const result: MenuLayout = {
    groups: layout.groups.map((g) => ({ ...g, items: [...g.items] })),
    hidden: layout.hidden.filter((id) => id !== "/cadastros"),
  };
  const seen = new Set(result.groups.flatMap((g) => g.items));
  for (const group of defaults) {
    const extras = group.items
      .map(menuItemId)
      .filter((id) => !seen.has(id) && !result.hidden.includes(id));
    if (!extras.length) continue;
    const target = result.groups.find(
      (g) =>
        g.id === "default:" + group.title ||
        g.title.toLocaleLowerCase() === group.title.toLocaleLowerCase() ||
        (group.title.toLocaleLowerCase() === "chat" &&
          g.title.toLocaleLowerCase("pt-BR") === "rotinas"),
    );
    if (target) {
      for (const id of extras) {
        const scheduleIndex = target.items.indexOf("/chat/agendamentos");
        if (id === "/chat/campanhas" && scheduleIndex >= 0)
          target.items.splice(scheduleIndex, 0, id);
        else target.items.push(id);
      }
    } else result.groups.push({ id: "default:" + group.title, title: group.title, items: extras });
    for (const id of extras) seen.add(id);
  }
  return result;
}

/** Project the effective sidebar without discarding shared choices outside the current view. */
export function effectiveMenuEditorLayout(
  layout: MenuLayout | null,
  effective: MenuGroup[],
): MenuLayout {
  const visible = new Set(effective.flatMap((group) => group.items.map(menuItemId)));
  const groups = effective.map((group) => ({
    id: layout?.groups.find((saved) => saved.title === group.title)?.id ?? "default:" + group.title,
    title: group.title,
    items: group.items.map(menuItemId),
  }));
  for (const saved of layout?.groups ?? []) {
    const remaining = saved.items.filter((id) => !visible.has(id));
    const existing = groups.find((group) => group.id === saved.id);
    if (existing) existing.items.push(...remaining.filter((id) => !existing.items.includes(id)));
    else if (remaining.length || saved.items.length === 0)
      groups.push({ ...saved, items: [...remaining] });
  }
  return { groups, hidden: [...(layout?.hidden ?? [])] };
}
