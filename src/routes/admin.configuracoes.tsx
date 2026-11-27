import {registrationSaveLabel} from "@/lib/registration-button";
import {SettingsBackLink} from "@/components/settings-hub";
import {useSearch as useRootSearch} from "@tanstack/react-router";
import {redirect as rootScreenRedirect} from "@tanstack/react-router";
import { CentralAction } from "@/components/central-action";
import * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AdminContainer } from "@/components/admin-shell";
import { Card, SectionHeader, Field, Input, Button, Select } from "@/components/trixus-library";
import { toast } from "sonner";
import {
  platformApi,
  type PlatformSettings,
  type PlatformRootTenantRegistry,
} from "@/lib/trixus-api";
import { LicencasSettingsContent } from "./admin.licencas";
import { MonitoramentoSettingsContent } from "./admin.monitoramento";
import { LogsSettingsContent } from "./admin.logs";
import { AuditoriaSettingsContent } from "./admin.auditoria";

const settingsTabs = [
  { value: "plataforma", label: "Configuração da Plataforma" },
  { value: "licencas", label: "Licenças" },
  { value: "monitoramento", label: "Monitoramento" },
  { value: "log", label: "Log" },
  { value: "auditoria", label: "Auditoria" },
] as const;

type SettingsTab = (typeof settingsTabs)[number]["value"];

export function normalizeTab(value: unknown): SettingsTab {
  return settingsTabs.some((tab) => tab.value === value) ? (value as SettingsTab) : "plataforma";
}

export const Route = createFileRoute("/admin/configuracoes")({
 beforeLoad: ({search})=>{throw rootScreenRedirect({to:"/assinaturas/configuracoes",search:search as never,replace:true});},
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  validateSearch: (search: Record<string, unknown>) => ({ tab: normalizeTab(search.tab) }),
  component: PlatformSettingsPage,
});

const fallbackSettings: PlatformSettings = {
  defaultTrialDays: 14,
  defaultSubscriptionPeriodDays: 30,
  defaultCurrency: "BRL",
};

export function PlatformSettingsPage() {
  const {tab}=useRootSearch({strict:false}) as {tab:ReturnType<typeof normalizeTab>};

  return (
    <AdminContainer>
      <SettingsBackLink/>
      {tab === "plataforma" && <PlatformSettingsContent />}
      {tab === "licencas" && <LicencasSettingsContent />}
      {tab === "monitoramento" && <MonitoramentoSettingsContent />}
      {tab === "log" && <LogsSettingsContent />}
      {tab === "auditoria" && <AuditoriaSettingsContent />}
    </AdminContainer>
  );
}

export function PlatformSettingsContent() {
  const [form, setForm] = React.useState<PlatformSettings>(fallbackSettings);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    platformApi
      .settings()
      .then(setForm)
      .catch((error) => toast.error((error as Error).message))
      .finally(() => setLoading(false));
  }, []);

  async function save() {
    if (!/^[A-Z]{3}$/.test(form.defaultCurrency)) {
      toast.error("Informe uma moeda ISO válida, como BRL.");
      return;
    }
    setSaving(true);
    try {
      setForm(await platformApi.updateSettings(form));
      toast.success("Configurações da plataforma atualizadas.");
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <SectionHeader
        title="Configurações da plataforma"
        subtitle="Valores aplicados nas novas tenants, assinaturas e faturas."
      />
      <Card className="max-w-2xl">
        <h3 className="text-sm font-semibold">Padrões operacionais</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Estas configurações são persistidas, auditadas e usadas pelo backend.
        </p>
        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          <Field label="Dias de trial padrão">
            <Input
              type="number"
              min={1}
              max={90}
              disabled={loading}
              value={form.defaultTrialDays}
              onChange={(event) =>
                setForm((current) => ({ ...current, defaultTrialDays: Number(event.target.value) }))
              }
            />
          </Field>
          <Field label="Dias do período padrão">
            <Input
              type="number"
              min={1}
              max={366}
              disabled={loading}
              value={form.defaultSubscriptionPeriodDays}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  defaultSubscriptionPeriodDays: Number(event.target.value),
                }))
              }
            />
          </Field>
          <Field label="Moeda padrão">
            <Input
              maxLength={3}
              disabled={loading}
              value={form.defaultCurrency}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  defaultCurrency: event.target.value.toUpperCase(),
                }))
              }
            />
          </Field>
        </div>
        <div className="mt-6 flex justify-end border-t border-border pt-4">
          <CentralAction permission="platform.settings.update">
            <Button
              variant="primary"
              className="save-action-button"
              onClick={save}
              disabled={loading || saving}
            >
              {saving ? "Salvando..." : registrationSaveLabel(true)}
            </Button>
          </CentralAction>
        </div>
      </Card>
      <RootTenantSettings />
    </>
  );
}

function RootTenantSettings() {
  const [registry, setRegistry] = React.useState<PlatformRootTenantRegistry | null>(null);
  const [selected, setSelected] = React.useState("");
  const [confirmation, setConfirmation] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => {
    let active = true;
    platformApi
      .rootTenant()
      .then((result) => {
        if (active) {
          setRegistry(result);
          setSelected(result.tenantId ?? "");
        }
      })
      .catch((e) => {
        if (active) setError((e as Error).message);
      });
    return () => {
      active = false;
    };
  }, []);
  async function save() {
    if (!registry?.canUpdate || !selected || confirmation.trim() !== selected) return;
    setSaving(true);
    setError(null);
    try {
      setRegistry(
        await platformApi.updateRootTenant({
          tenantId: selected,
          confirmRootTenantId: confirmation.trim(),
        }),
      );
      setConfirmation("");
      toast.success("Tenant raiz configurada com confirmação e histórico.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <Card className="mt-6 max-w-2xl">
      <h3 className="text-sm font-semibold">Tenant raiz TRIXUS</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        Selecione o ambiente operacional da equipe. Esta configuração não cria usuários, vínculos ou
        tenants e não concede permissões globais.
      </p>
      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}
      {!registry && !error && (
        <p className="mt-3 text-sm text-muted-foreground">Carregando configuração...</p>
      )}
      {registry && (
        <div className="mt-3 space-y-3">
          <p className="text-sm">
            Identificador atual:{" "}
            <span className="break-all font-mono">{registry.tenantId ?? "Não configurado"}</span>
          </p>
          {registry.locked ? (
            <p className="text-sm text-muted-foreground">
              Definida pela configuração protegida do ambiente. A alteração por esta tela está
              bloqueada.
            </p>
          ) : !registry.options.length ? (
            <p className="text-sm text-muted-foreground">
              Nenhuma tenant operacional com vínculo ativo autorizado está disponível para sua
              identidade. É necessário configurar esse vínculo pelo fluxo de acesso existente.
            </p>
          ) : (
            <>
              <Field label="Tenant operacional">
                <Select
                  disabled={!registry.canUpdate || saving}
                  value={selected}
                  onChange={(e) => {
                    setSelected(e.target.value);
                    setConfirmation("");
                  }}
                >
                  <option value="">Selecione uma tenant</option>
                  {registry.options.map((tenant) => (
                    <option key={tenant.id} value={tenant.id}>
                      {tenant.name} · {tenant.slug}
                    </option>
                  ))}
                </Select>
              </Field>
              {selected && (
                <p className="break-all text-xs text-muted-foreground">
                  Identificador selecionado: {selected}
                </p>
              )}
              <Field label="Confirme digitando o identificador da tenant">
                <Input
                  disabled={!registry.canUpdate || saving}
                  value={confirmation}
                  onChange={(e) => setConfirmation(e.target.value)}
                  autoComplete="off"
                />
              </Field>
              <div className="flex justify-end">
                <CentralAction permission="platform.settings.update">
                  <Button
                    disabled={
                      !registry.canUpdate || saving || !selected || confirmation.trim() !== selected
                    }
                    onClick={() => void save()}
                  >
                    {saving ? "Salvando..." : "Confirmar tenant raiz"}
                  </Button>
                </CentralAction>
              </div>
            </>
          )}
        </div>
      )}
    </Card>
  );
}
