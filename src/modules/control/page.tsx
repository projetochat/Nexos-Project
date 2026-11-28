import { NumberInput } from "@/components/trixus-library/typed-inputs";
import { registrationSaveLabel } from "@/lib/registration-button";
import { Switch } from "@/components/ui/switch";
import { Navigate } from "@tanstack/react-router";
import * as React from "react";
import { Button, Field, Input, Textarea } from "@/components/trixus-library";
import { CONTROL_FEATURES, CONTROL_LIMITS, type ControlPolicy, type ControlTenant } from "./api";
const featureLabels: Record<string, string> = {
  chat: "Chat",
  campaigns: "Campanhas do Chat",
  tickets: "Chamados",
  subscriptions: "Assinaturas",
  multipleConnections: "Múltiplas conexões",
  storage: "Armazenamento",
  realtime: "Atualizações em tempo real",
  contacts: "Contatos",
  groups: "Grupos",
  conversationHistory: "Histórico de conversas",
  quickMessages: "Mensagens rápidas",
  appointments: "Agendamentos",
};
const limitLabels: Record<string, string> = {
  maxUsers: "Usuários",
  maxDepartments: "Departamentos",
  maxConnections: "Conexões",
  maxCampaigns: "Campanhas",
  maxContacts: "Contatos",
  maxCampaignRecipients: "Destinatários por campanha",
  maxStorageBytes: "Armazenamento em bytes",
};
const statuses: Record<string, string> = {
  ACTIVE: "Ativa",
  TRIAL: "Avaliação",
  SUSPENDED: "Suspensa",
  TERMINATED: "Encerrada",
  PAST_DUE: "Pendente",
  PROVISIONING: "Em preparação",
};
const defaultFeatures = () =>
  Object.fromEntries(
    CONTROL_FEATURES.map((key) => [
      key,
      key === "contacts" || key === "storage" || key === "realtime",
    ]),
  );
const defaultLimits = () => ({
  maxUsers: 3,
  maxDepartments: 2,
  maxConnections: 1,
  maxCampaigns: 0,
  maxContacts: 1000,
  maxCampaignRecipients: 0,
  maxStorageBytes: 52428800,
});
export function ControlPage() {
  return <Navigate to="/assinaturas/tenants" replace />;
}
function EntitlementFields({
  features,
  limits,
  setFeatures,
  setLimits,
  root = false,
  disabled = false,
}: {
  features: Record<string, boolean>;
  limits: Record<string, number>;
  setFeatures: (value: Record<string, boolean>) => void;
  setLimits: (value: Record<string, number>) => void;
  root?: boolean;
  disabled?: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="space-y-3">
      <h3 className="font-semibold">Módulos e recursos</h3>
      {root && (
        <p>
          A tenant raiz mantém todos os módulos disponíveis. As permissões de cada pessoa continuam
          sendo definidas pelo perfil.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {CONTROL_FEATURES.filter((key) => key !== "campaigns").map((key) => (
          <div
            key={key}
            className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-1 px-4 py-3"
          >
            <span className="text-sm">{featureLabels[key]}</span>
            <Switch
              aria-label={featureLabels[key]}
              checked={features[key] === true}
              disabled={disabled || root}
              onCheckedChange={(checked) => setFeatures({ ...features, [key]: checked })}
            />
          </div>
        ))}
      </div>
      <h3 className="font-semibold">Limites</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        {CONTROL_LIMITS.map((key) => (
          <Field key={key} label={limitLabels[key]}>
            <NumberInput
              required
              min={0}
              max={Number.MAX_SAFE_INTEGER}
              step={1}
              value={limits[key]}
              onChange={(event) => setLimits({ ...limits, [key]: Number(event.target.value) })}
            />
          </Field>
        ))}
      </div>
    </fieldset>
  );
}
export function PolicyForm({
  tenant,
  writable,
  pending,
  onSave,
  onImport,
}: {
  tenant: ControlTenant;
  writable: boolean;
  pending: boolean;
  onSave: (body: unknown) => Promise<void>;
  onImport: () => Promise<void>;
}) {
  const [features, setFeatures] = React.useState(tenant.policy?.features ?? defaultFeatures());
  const [limits, setLimits] = React.useState<Record<string, number>>(
    tenant.policy?.limits ?? defaultLimits(),
  );
  const [reason, setReason] = React.useState("");
  const [confirmImport, setConfirmImport] = React.useState(false);
  if (!tenant.policy)
    return (
      <div className="space-y-3">
        <p>
          Esta empresa ainda utiliza os direitos do contrato legado. A importação preserva os
          valores-base e as sobrescritas existentes.
        </p>
        <label className="flex gap-2">
          <input
            type="checkbox"
            checked={confirmImport}
            onChange={(event) => setConfirmImport(event.target.checked)}
          />
          Confirmo a importação dos direitos atuais para o Controle independente.
        </label>
        {writable && (
          <Button disabled={pending || !confirmImport} onClick={onImport}>
            Importar direitos atuais
          </Button>
        )}
      </div>
    );
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        void onSave({
          expectedRevision: tenant.policy!.revision,
          mode: tenant.policy!.mode,
          composition: tenant.policy!.composition,
          features,
          limits,
          reason,
        });
      }}
    >
      <EntitlementFields
        features={features}
        limits={limits}
        setFeatures={setFeatures}
        setLimits={setLimits}
        root={tenant.root}
        disabled={!writable || pending}
      />
      <p className="text-sm text-muted-foreground">
        Sobrescritas individuais já existentes continuam aplicáveis. Estas alterações não modificam
        um plano comercial.
      </p>
      {writable && (
        <>
          <Field label="Motivo *">
            <Textarea
              required
              minLength={3}
              maxLength={500}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
          <Button disabled={pending}>{registrationSaveLabel(true)}</Button>
        </>
      )}
    </form>
  );
}
