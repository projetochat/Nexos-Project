import { toast } from "sonner";
import { settingsRestoredMessage } from "@/lib/settings-restored-message";
import { registrationSaveLabel } from "@/lib/registration-button";
import * as React from "react";
import { Settings, RotateCcw, FileText, BarChart3, TableProperties } from "lucide-react";
import { Modal } from "./modal";
import { Button } from "./ui-kit";
import { Switch } from "./ui/switch";
export function DashboardSettingsButton({
  onClick,
  disabled,
  label = "Config. Dashboard",
}: {
  onClick: () => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <Button
      variant="secondary"
      size="sm"
      data-compact-on-mobile
      className="max-sm:!w-9 max-sm:!px-0"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
    >
      <Settings className="h-4 w-4" />
      <span className="hidden sm:inline">{label}</span>
    </Button>
  );
}
/** Each future module supplies its own registered widgets and versioned persistence API. */
export function ModuleDashboardSettings({
  open,
  onClose,
  moduleName,
  definitions,
  widgets,
  revision,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  moduleName: string;
  definitions: { id: string; label: string }[];
  widgets: Record<string, boolean>;
  revision: number;
  onSave: (widgets: Record<string, boolean>, expectedRevision: number) => Promise<void>;
}) {
  const [draft, setDraft] = React.useState(widgets);
  const [expected, setExpected] = React.useState(revision);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");
  const previousOpen = React.useRef(false);
  React.useEffect(() => {
    if (open && !previousOpen.current) {
      setDraft({ ...widgets });
      setExpected(revision);
      setError("");
    }
    previousOpen.current = open;
  }, [open, widgets, revision]);
  const save = async () => {
    if (!definitions.some((x) => draft[x.id])) {
      setError("Selecione ao menos um indicador.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onSave(draft, expected);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível salvar a configuração.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      dismissible={!saving}
      title="Config. Dashboard"
      description={`${moduleName} · escolha os indicadores exibidos.`}
      size="xl"
      className="sm:max-w-5xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <Button
            variant="ghost"
            disabled={saving}
            onClick={() => {
              setDraft(Object.fromEntries(definitions.map((item) => [item.id, true])));
              toast.success(settingsRestoredMessage(`Dashboard ${moduleName}`));
            }}
          >
            <RotateCcw className="h-4 w-4" />
            Restaurar padrão
          </Button>
          <div className="ml-auto flex gap-2">
            <Button variant="ghost" size="sm" disabled={saving} onClick={onClose}>
              Cancelar
            </Button>
            <Button disabled={saving} onClick={() => void save()}>
              {saving ? "Salvando..." : registrationSaveLabel(true)}
            </Button>
          </div>
        </div>
      }
    >
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {definitions.map((item, index) => {
          const isChart = ["byStatus", "byCategory", "completion"].includes(item.id);
          const Icon = item.id === "recent" ? TableProperties : isChart ? BarChart3 : FileText;
          return (
            <div
              key={item.id}
              className="grid min-h-32 grid-cols-[auto_minmax(0,1fr)] grid-rows-[1fr_auto] gap-x-3 gap-y-3 rounded-xl border border-border bg-surface-1 p-3 transition hover:border-primary/30 hover:bg-surface-2"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-medium">{item.label}</h3>
                <p className="text-xs text-muted-foreground">
                  {item.id === "recent" ? "Tabela" : isChart ? "Gráfico" : "Indicador"} ·{" "}
                  {moduleName}
                </p>
              </div>
              <div className="col-span-2 flex items-center justify-between border-t border-border pt-3">
                <span className="text-xs text-muted-foreground">{index + 1}</span>
                <Switch
                  aria-label={`Exibir ${item.label}`}
                  checked={draft[item.id] === true}
                  disabled={saving}
                  onCheckedChange={(checked) =>
                    setDraft((current) => ({ ...current, [item.id]: checked }))
                  }
                />
              </div>
            </div>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}
    </Modal>
  );
}
