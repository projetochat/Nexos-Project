import { settingsRestoredMessage } from "@/lib/settings-restored-message";
import { cleanSettingsTabUrl } from "@/lib/settings-tab-navigation";
import { Switch } from "@/components/ui/switch";
import { registrationSaveLabel } from "@/lib/registration-button";
import { CompanySettingsTabs } from "@/components/company-settings-tabs";
import * as React from "react";
import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { RotateCcw, Save, Play, PauseCircle, Clock, UserPlus } from "lucide-react";
import { Button, Card, Input } from "@/components/trixus-library";
import {
  DEFAULT_QUEUE_PREFS,
  QUEUE_ICON_COLOR,
  loadQueuePrefs,
  resetQueuePrefs,
  saveQueuePrefs,
  type QueueId,
  type QueuePref,
} from "@/lib/queue-prefs";

export const Route = createFileRoute("/configuracoes/geral")({
  beforeLoad: ({ location }) => cleanSettingsTabUrl("general", location),
  validateSearch: (s: Record<string, unknown>): { tab?: string } => ({
    tab: typeof s.tab === "string" ? s.tab : undefined,
  }),
  component: () => <CompanySettingsTabs />,
});

const QUEUE_ICON: Record<QueueId, React.ComponentType<{ className?: string }>> = {
  ativas: Play,
  standby: PauseCircle,
  fila: Clock,
  leads: UserPlus,
};

export function GeralPage() {
  const [prefs, setPrefs] = React.useState<QueuePref[]>(() => loadQueuePrefs());
  const [dirty, setDirty] = React.useState(false);

  const update = (next: QueuePref[]) => {
    setPrefs(next);
    setDirty(true);
  };

  const rename = (id: QueueId, label: string) => {
    update(prefs.map((p) => (p.id === id ? { ...p, label } : p)));
  };

  const toggle = (id: QueueId, enabled: boolean) => {
    if (id !== "standby") return;
    update(prefs.map((p) => (p.id === id ? { ...p, enabled } : p)));
  };

  const handleSave = () => {
    const cleaned = prefs.map((p) => ({
      ...p,
      label: p.label.trim() || DEFAULT_QUEUE_PREFS.find((d) => d.id === p.id)!.label,
    }));
    saveQueuePrefs(cleaned);
    setPrefs(cleaned);
    setDirty(false);
    toast.success("Configurações de filas atualizadas.");
  };

  const handleReset = () => {
    resetQueuePrefs();
    setPrefs(DEFAULT_QUEUE_PREFS.map((p) => ({ ...p })));
    setDirty(false);
    toast.success(settingsRestoredMessage("Filas do Chat"));
  };

  return (
    <div className="space-y-3">
      <Card>
        <div className="mb-3">
          <h2 className="text-base font-semibold">Filas do chat</h2>
          <p className="text-sm text-muted-foreground">
            Renomeie as filas exibidas na tela de conversas. Stand By também pode ser desativada. O
            padrão do sistema pode ser restaurado a qualquer momento.
          </p>
        </div>

        <ul className="grid gap-3 lg:grid-cols-2">
          {prefs.map((p, index) => {
            const Icon = QUEUE_ICON[p.id];
            const defaultLabel = DEFAULT_QUEUE_PREFS.find((d) => d.id === p.id)!.label;
            return (
              <li
                key={p.id}
                className="flex min-w-0 items-center gap-3 rounded-lg border border-border p-3"
              >
                <div className="flex w-5 shrink-0 items-center justify-center font-mono text-xs text-muted-foreground">
                  {index + 1}
                </div>
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-1 text-muted-foreground">
                  <Icon className={`h-4 w-4 ${QUEUE_ICON_COLOR[p.id]}`} />
                </div>
                <div className="min-w-0 flex-1">
                  <Input
                    value={p.label}
                    maxLength={24}
                    onChange={(e) => rename(p.id, e.target.value)}
                    placeholder={defaultLabel}
                  />
                </div>
                {p.id === "standby" && (
                  <Switch
                    aria-label="Ativar Stand By"
                    checked={p.enabled}
                    onCheckedChange={(enabled) => toggle(p.id, enabled)}
                  />
                )}
              </li>
            );
          })}
        </ul>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <Button variant="ghost" onClick={handleReset}>
            <RotateCcw className="mr-1.5 h-4 w-4" />
            Restaurar padrão
          </Button>
          <div className="flex items-center gap-2">
            {dirty && <span className="text-xs text-muted-foreground">Alterações não salvas</span>}
            <Button
              variant="primary"
              className="save-action-button"
              onClick={handleSave}
              disabled={!dirty}
            >
              <Save className="mr-1.5 h-4 w-4" />
              {registrationSaveLabel(true)}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
