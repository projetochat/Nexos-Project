import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import { toast } from "sonner";
import { settingsRestoredMessage } from "@/lib/settings-restored-message";
import { SearchInput } from "@/components/ui-kit";
import { registrationSaveLabel } from "@/lib/registration-button";
import * as React from "react";
import {
  Settings,
  GripVertical,
  Plus,
  ArrowUp,
  ArrowDown,
  X,
  RotateCcw,
  ChevronDown,
  ChevronRight,
  PanelLeft,
  Eye,
} from "lucide-react";
import { Modal } from "./modal";
import { Button, Card, Input, LogoMark } from "./ui-kit";
import {
  defaultMenuLayout,
  applyMenuLayout,
  menuEditorLayout,
  moveMenuItem,
  type MenuLayout,
  type MenuGroup,
  type MenuItem,
} from "@/lib/menu-layout";
import { menuItemId } from "@/lib/menu-item-id";

type Props = {
  previewGroups?: (draft: MenuLayout) => MenuGroup[];
  tile?: boolean;
  inline?: boolean;
  defaults: MenuGroup[];
  items: (MenuItem & { icon?: React.ComponentType<{ className?: string }> })[];
  layout: MenuLayout | null;
  raw: string;
  scope: string | null;
  save: (layout: MenuLayout | null, raw: string, scope: string | null) => void | Promise<void>;
};
export function MenuSettings({
  defaults,
  items,
  layout,
  raw,
  scope,
  save,
  tile = false,
  inline = false,
  previewGroups,
}: Props) {
  const [open, setOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState<Set<string>>(() => new Set());
  const [draft, setDraft] = React.useState<MenuLayout>(() => defaultMenuLayout(defaults));
  const [expected, setExpected] = React.useState({ raw, scope });
  const [query, setQuery] = React.useState("");
  const [groupName, setGroupName] = React.useState("");
  const [target, setTarget] = React.useState("");
  const [error, setError] = React.useState("");
  const [restoring, setRestoring] = React.useState(false);
  const [drag, setDrag] = React.useState<{ kind: "item" | "group"; id: string } | null>(null);
  const registry = new Map(items.map((item) => [menuItemId(item), item]));
  const selected = new Set(draft.groups.flatMap((group) => group.items));
  const activeTarget = draft.groups.some((group) => group.id === target)
    ? target
    : (draft.groups[0]?.id ?? "");
  React.useEffect(() => {
    setOpen(false);
  }, [scope]);
  const editorSource = React.useRef({ layout, defaults, raw, scope });
  editorSource.current = { layout, defaults, raw, scope };
  const begin = React.useCallback(() => {
    const { layout, defaults, raw, scope } = editorSource.current;
    setDraft(menuEditorLayout(layout, defaults));
    setExpected({ raw, scope });
    setQuery("");
    setCollapsed(new Set());
    setError("");
    setRestoring(false);
    setOpen(true);
  }, []);
  const initialLayoutFingerprint = JSON.stringify(layout);
  React.useEffect(() => {
    if (inline && scope) begin();
  }, [inline, scope, raw, initialLayoutFingerprint, begin]);
  function update(next: MenuLayout) {
    if (saving) return;
    setDraft(next);
    setRestoring(false);
    setError("");
  }
  function move(item: string, group: string, before?: string) {
    update(moveMenuItem(draft, item, group, before));
  }
  function reorderGroup(id: string, before: string) {
    if (id === before) return;
    const group = draft.groups.find((g) => g.id === id);
    if (!group) return;
    const groups = draft.groups.filter((g) => g.id !== id);
    groups.splice(
      groups.findIndex((g) => g.id === before),
      0,
      group,
    );
    update({ ...draft, groups });
  }
  function drop(event: React.DragEvent, group: string, before?: string) {
    event.preventDefault();
    event.stopPropagation();
    if (drag?.kind === "item") move(drag.id, group, before);
    if (drag?.kind === "group") reorderGroup(drag.id, group);
    setDrag(null);
  }
  function shiftItem(id: string, groupId: string, delta: number) {
    const group = draft.groups.find((g) => g.id === groupId)!;
    const index = group.items.indexOf(id),
      next = index + delta;
    if (next < 0 || next >= group.items.length) return;
    const reordered = [...group.items];
    [reordered[index], reordered[next]] = [reordered[next], reordered[index]];
    update({
      ...draft,
      groups: draft.groups.map((g) => (g.id === groupId ? { ...g, items: reordered } : g)),
    });
  }
  return (
    <>
      {!inline &&
        (tile ? (
          <button
            type="button"
            onClick={begin}
            disabled={!scope || saving}
            aria-label="Configuração de Menu"
            className="group flex min-h-14 w-full min-w-0 items-center gap-3 rounded-lg border border-border bg-surface-1 px-4 py-2.5 text-left transition hover:border-primary/30 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            <Settings className="h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">Configuração de Menu</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Organize o menu compartilhado da empresa.
              </span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
          </button>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            data-compact-on-mobile
            className="max-sm:!w-9 max-sm:!px-0"
            onClick={begin}
            disabled={!scope || saving}
            aria-label="Configuração de Menu"
            title="Configuração de Menu"
          >
            <Settings className="h-4 w-4" />
            <span className="hidden sm:inline">Configuração de Menu</span>
          </Button>
        ))}
      <MenuEditorSurface
        inline={inline}
        open={open}
        onClose={() => setOpen(false)}
        dismissible={!saving}
        title="Configuração de Menu"
        size="xl"
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-3">
            <Button
              variant="ghost"
              disabled={saving}
              onClick={() => {
                setDraft(defaultMenuLayout(defaults));
                setRestoring(true);
                setError("");
              }}
            >
              <RotateCcw className="h-4 w-4" />
              Restaurar padrão
            </Button>
            <div className="ml-auto flex gap-2">
              <Button
                variant="secondary"
                disabled={saving}
                onClick={() => (inline ? begin() : setOpen(false))}
              >
                Cancelar
              </Button>
              <Button
                disabled={saving}
                onClick={async () => {
                  setSaving(true);
                  try {
                    await save(restoring ? null : draft, expected.raw, expected.scope);
                    if (restoring) toast.success(settingsRestoredMessage("Configuração de Menu"));
                    setOpen(false);
                  } catch (e) {
                    setError(e instanceof Error ? e.message : "Não foi possível salvar o menu.");
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                {saving ? "Salvando..." : registrationSaveLabel(true)}
              </Button>
            </div>
          </div>
        }
      >
        <fieldset disabled={saving} className="min-w-0 border-0 p-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              Arraste itens e agrupadores ou use os seletores e as setas. Esta organização é
              compartilhada por todos na empresa.
            </p>
          </div>
          {restoring && (
            <p role="status" className="mb-3 text-sm text-primary">
              O menu padrão será restaurado ao salvar.
            </p>
          )}
          {error && (
            <p role="alert" className="mb-3 text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(220px,.85fr)_minmax(0,1.4fr)] xl:grid-cols-[minmax(200px,.8fr)_minmax(0,1.4fr)_240px]">
            <section aria-label="Cadastros disponíveis" className="min-w-0 space-y-3">
              <h3 className="font-semibold">Cadastros disponíveis</h3>
              <p className="text-xs text-muted-foreground">
                Inclui as telas que só aparecem em Cadastros. Adicione-as em qualquer agrupador do
                menu.
              </p>
              <SearchInput
                ariaLabel="Buscar telas disponíveis"
                placeholder="Buscar tela ou cadastro..."
                value={query}
                onChange={setQuery}
              />
              <label className="flex items-center gap-2 text-sm">
                Adicionar em
                <select
                  aria-label="Agrupador de destino"
                  className="min-w-0 flex-1 rounded border border-border bg-background p-2"
                  value={activeTarget}
                  onChange={(e) => setTarget(e.target.value)}
                >
                  {draft.groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title}
                    </option>
                  ))}
                </select>
              </label>
              <div className="space-y-1">
                {items
                  .filter(
                    (item) =>
                      !selected.has(menuItemId(item)) &&
                      searchTextMatches(item.label.toLocaleLowerCase(), query.toLocaleLowerCase()),
                  )
                  .map((item) => (
                    <div
                      key={menuItemId(item)}
                      draggable
                      onDragStart={(e) => {
                        setDrag({ kind: "item", id: menuItemId(item) });
                        e.dataTransfer.setData("text/plain", menuItemId(item));
                      }}
                      onDragEnd={() => setDrag(null)}
                      className="flex items-center gap-2 rounded-md border border-border bg-background px-2 py-2 text-sm"
                    >
                      <GripVertical className="h-4 w-4 cursor-grab text-muted-foreground" />
                      <span className="flex-1">{item.label}</span>
                      <Button
                        variant="secondary"
                        size="sm"
                        className="!h-6 !px-2 !text-xs"
                        disabled={!activeTarget}
                        aria-label={`Adicionar ${item.label} ao menu`}
                        onClick={() => move(menuItemId(item), activeTarget)}
                      >
                        <Plus className="h-4 w-4" />
                        Adicionar
                      </Button>
                    </div>
                  ))}
              </div>
              {!items.some(
                (item) =>
                  !selected.has(menuItemId(item)) &&
                  searchTextMatches(item.label.toLocaleLowerCase(), query.toLocaleLowerCase()),
              ) && (
                <p className="py-4 text-sm text-muted-foreground">
                  Nenhuma tela disponível para esta busca.
                </p>
              )}
            </section>
            <section aria-label="Menu personalizado" className="min-w-0 space-y-3">
              <h3 className="flex items-center gap-2 font-semibold">
                <PanelLeft className="h-4 w-4" />
                Meu menu
              </h3>
              <p className="text-xs text-muted-foreground">
                Expanda um agrupador para organizar os atalhos. A prévia acompanha suas alterações.
              </p>
              <div className="flex gap-2">
                <Input
                  aria-label="Nome do novo agrupador"
                  placeholder="Novo agrupador"
                  maxLength={60}
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                />
                <Button
                  variant="secondary"
                  aria-label="Criar agrupador"
                  onClick={() => {
                    const title = groupName.trim();
                    if (!title) {
                      setError("Informe o nome do agrupador.");
                      return;
                    }
                    if (
                      draft.groups.some(
                        (g) => g.title.toLocaleLowerCase() === title.toLocaleLowerCase(),
                      )
                    ) {
                      setError("Já existe um agrupador com esse nome.");
                      return;
                    }
                    const id = "custom:" + crypto.randomUUID();
                    update({ ...draft, groups: [...draft.groups, { id, title, items: [] }] });
                    setTarget(id);
                    setGroupName("");
                  }}
                >
                  <Plus className="h-4 w-4" />
                  Criar
                </Button>
              </div>
              {draft.groups.map((group, index) => (
                <div
                  key={group.id}
                  className="rounded-lg border border-border bg-surface-1 p-2"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => drop(e, group.id)}
                >
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label={`${collapsed.has(group.id) ? "Expandir" : "Recolher"} agrupador ${group.title}`}
                      aria-expanded={!collapsed.has(group.id)}
                      className="rounded p-1 text-muted-foreground hover:bg-surface-2"
                      onClick={() =>
                        setCollapsed((current) => {
                          const next = new Set(current);
                          if (next.has(group.id)) next.delete(group.id);
                          else next.add(group.id);
                          return next;
                        })
                      }
                    >
                      {collapsed.has(group.id) ? (
                        <ChevronRight className="h-4 w-4" />
                      ) : (
                        <ChevronDown className="h-4 w-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      draggable
                      onDragStart={(e) => {
                        e.stopPropagation();
                        setDrag({ kind: "group", id: group.id });
                        e.dataTransfer.setData("text/plain", group.id);
                      }}
                      onDragEnd={() => setDrag(null)}
                      aria-label={`Arrastar agrupador ${group.title}`}
                      className="cursor-grab p-1"
                    >
                      <GripVertical className="h-4 w-4" />
                    </button>
                    <Input
                      aria-label={`Nome do agrupador ${index + 1}`}
                      value={group.title}
                      maxLength={60}
                      onChange={(e) =>
                        update({
                          ...draft,
                          groups: draft.groups.map((g) =>
                            g.id === group.id ? { ...g, title: e.target.value } : g,
                          ),
                        })
                      }
                    />
                    <button
                      type="button"
                      aria-label={`Subir agrupador ${group.title}`}
                      disabled={index === 0}
                      className="p-1 disabled:opacity-30"
                      onClick={() => reorderGroup(group.id, draft.groups[index - 1].id)}
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Descer agrupador ${group.title}`}
                      disabled={index === draft.groups.length - 1}
                      className="p-1 disabled:opacity-30"
                      onClick={() => {
                        const groups = [...draft.groups];
                        [groups[index], groups[index + 1]] = [groups[index + 1], groups[index]];
                        update({ ...draft, groups });
                      }}
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Excluir agrupador ${group.title}`}
                      disabled={group.items.includes("/cadastros")}
                      title={
                        group.items.includes("/cadastros")
                          ? "Mova o acesso a Cadastros para outro agrupador antes de excluir este."
                          : "Excluir agrupador"
                      }
                      className="p-1 text-muted-foreground hover:text-destructive"
                      onClick={() =>
                        update({
                          groups: draft.groups.filter((g) => g.id !== group.id),
                          hidden: [...new Set([...draft.hidden, ...group.items])],
                        })
                      }
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div
                    hidden={collapsed.has(group.id)}
                    className="ml-3 mt-2 space-y-1 border-l border-border pl-3"
                  >
                    {group.items
                      .filter((id) => registry.has(id))
                      .map((id, itemIndex) => (
                        <div
                          key={id}
                          draggable
                          onDragStart={(e) => {
                            e.stopPropagation();
                            setDrag({ kind: "item", id });
                            e.dataTransfer.setData("text/plain", id);
                          }}
                          onDragEnd={() => setDrag(null)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => drop(e, group.id, id)}
                          className="flex flex-wrap items-center gap-1.5 rounded-md bg-background px-2 py-1.5 text-sm"
                        >
                          <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-muted-foreground" />
                          <span className="min-w-24 flex-1">{registry.get(id)!.label}</span>
                          <select
                            aria-label={`Agrupador de ${registry.get(id)!.label}`}
                            value={group.id}
                            onChange={(e) => move(id, e.target.value)}
                            className="max-w-40 rounded border border-border bg-background p-1 text-xs"
                          >
                            {draft.groups.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.title}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            aria-label={`Subir ${registry.get(id)!.label}`}
                            disabled={itemIndex === 0}
                            className="p-1 disabled:opacity-30"
                            onClick={() => shiftItem(id, group.id, -1)}
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Descer ${registry.get(id)!.label}`}
                            className="p-1 disabled:opacity-30"
                            disabled={itemIndex === group.items.length - 1}
                            onClick={() => shiftItem(id, group.id, 1)}
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Deixar somente em Cadastros: ${registry.get(id)!.label}`}
                            disabled={id === "/cadastros"}
                            title={
                              id === "/cadastros"
                                ? "Acesso permanente a Cadastros e Configuração de Menu"
                                : "Deixar somente em Cadastros"
                            }
                            className="p-1"
                            onClick={() =>
                              update({
                                groups: draft.groups.map((g) => ({
                                  ...g,
                                  items: g.items.filter((x) => x !== id),
                                })),
                                hidden: [...new Set([...draft.hidden, id])],
                              })
                            }
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    {!group.items.some((id) => registry.has(id)) && (
                      <p className="rounded border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                        Arraste um cadastro para este agrupador.
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </section>
            <section
              aria-label="Prévia da sidebar"
              className="min-w-0 lg:col-span-2 xl:sticky xl:top-0 xl:col-span-1"
            >
              <h3 className="mb-3 flex items-center gap-2 font-semibold">
                <Eye className="h-4 w-4" />
                Prévia do menu
              </h3>
              <div className="overflow-hidden rounded-xl border border-border bg-surface-1 shadow-sm">
                <div className="flex items-center gap-2 border-b border-border px-4 py-3 font-semibold">
                  <LogoMark size={28} />
                  Trixus
                </div>
                <div className="space-y-3 p-3">
                  <div className="rounded-md px-2 py-1.5 text-sm text-muted-foreground">
                    Dashboards
                  </div>
                  {(previewGroups
                    ? previewGroups(draft)
                    : applyMenuLayout(defaults, items, draft)
                  ).map((group, index) => (
                    <div key={index}>
                      <p className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                        {group.title}
                      </p>
                      <div className="space-y-0.5">
                        {group.items.map((item) => (
                          <div
                            key={menuItemId(item)}
                            className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-foreground"
                          >
                            {React.createElement(
                              registry.get(menuItemId(item))?.icon ?? ChevronRight,
                              { className: "h-4 w-4 shrink-0 text-muted-foreground" },
                            )}
                            <span className="truncate">{item.label}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                  <div className="border-t border-border px-2 pt-3 text-sm text-muted-foreground">
                    Configurações
                  </div>
                </div>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Prévia sem navegação. Cada perfil verá somente as telas liberadas para ele. As
                alterações entram ao salvar.
              </p>
            </section>
          </div>
        </fieldset>
      </MenuEditorSurface>
    </>
  );
}

function MenuEditorSurface({
  inline,
  children,
  footer,
  title,
  ...props
}: React.ComponentProps<typeof Modal> & { inline?: boolean }) {
  if (!inline)
    return (
      <Modal {...props} title={title} footer={footer}>
        {children}
      </Modal>
    );
  return (
    <Card>
      <h2 className="mb-3 text-lg font-semibold">{title}</h2>
      {children}
      <div className="mt-5 border-t border-border pt-4">{footer}</div>
    </Card>
  );
}
