import { showRequiredFieldsToast } from "@/lib/required-fields";
import { TelemetryLookup } from "./lookup";
import * as React from "react";
import { Modal } from "@/components/trixus-library";
import { Button, Field, Input, Select } from "@/components/trixus-library";
import { telemetryManagementApi as api, type TelemetryReferences } from "./api";
export function RecordOccurrenceModal({
  references,
  onClose,
  onSaved,
}: {
  references?: TelemetryReferences;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [vehicleId, setVehicleId] = React.useState("");
  const [ruleId, setRuleId] = React.useState("");
  const [integration, setIntegration] = React.useState("");
  const [code, setCode] = React.useState("");
  const [date, setDate] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");
  const [requestId] = React.useState(() => crypto.randomUUID());
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const missing = [
      ...(!integration ? ["Plataforma"] : []),
      ...(!vehicleId ? ["Veículo"] : []),
      ...(!ruleId || !code ? ["Evento"] : []),
      ...(!date ? ["Data e hora da ocorrência"] : []),
    ];
    if (missing.length) {
      showRequiredFieldsToast(missing);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const result = await api.record({
        integrationId: integration,
        vehicleId: vehicleId,
        code,
        occurredAt: new Date(date).toISOString(),
        externalId: requestId,
      });
      if (result.status === "quarantined")
        setError(
          "O evento foi registrado para revisão, pois o veículo ou o evento não está ativo/mapeado. Não repita este registro.",
        );
      else await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível registrar.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      dismissible={!saving}
      title="Registrar ocorrência manual"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={saving} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="manual-telemetry" disabled={saving || !references}>
            {saving ? "Registrando..." : "Registrar"}
          </Button>
        </div>
      }
    >
      <form id="manual-telemetry" className="space-y-3" onSubmit={(e) => void save(e)}>
        <p className="text-sm text-muted-foreground">
          Registro operacional manual. Nenhum dado será enviado às plataformas ou ao WhatsApp.
        </p>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <TelemetryLookup
          kind="integrations"
          label="Plataforma"
          required
          value={integration}
          onChange={(id) => {
            setIntegration(id);
            setVehicleId("");
            setRuleId("");
            setCode("");
          }}
        />
        <TelemetryLookup
          kind="vehicles"
          label="Veículo"
          required
          integrationId={integration}
          disabled={!integration || saving}
          value={vehicleId}
          onChange={(id, row) => {
            setVehicleId(id);
          }}
        />
        <TelemetryLookup
          kind="rules"
          label="Evento"
          required
          integrationId={integration}
          disabled={!integration || saving}
          value={ruleId}
          onChange={(id, row) => {
            setRuleId(id);
            setCode(row?.externalCode ?? "");
          }}
        />
        <Field label="Data e hora da ocorrência *">
          <Input
            required
            type="datetime-local"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
      </form>
    </Modal>
  );
}
