import { useEffect, useState } from "react";
import { apiRequest } from "@/lib/trixus-api";
import { Button, Field, NumberInput, Select } from "@/components/trixus-library";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
type Settings = {
  enabled: boolean;
  provider: string;
  language: "pt" | "en" | "es" | "auto";
  automatic: boolean;
  retention_days: number;
  connection_id: string | null;
  model: string | null;
  connections: Array<{ id: string; name: string }>;
  models: string[];
};
export function NativeCallSettings() {
  const [value, setValue] = useState<Settings>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void apiRequest<Settings>("/chat/calls/transcription-settings")
      .then((v) => {
        if (active) setValue(v);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, []);
  async function save() {
    if (!value) return;
    setBusy(true);
    setError("");
    try {
      setValue(
        await apiRequest("/chat/calls/transcription-settings", {
          method: "POST",
          body: JSON.stringify({
            enabled: value.enabled,
            language: value.language,
            automatic: value.automatic,
            retentionDays: value.retention_days,
            provider: value.provider,
            connectionId: value.connection_id,
            model: value.model,
          }),
        }),
      );
      toast.success("Configuração de transcrição salva.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setBusy(false);
    }
  }
  if (!value)
    return (
      <p role="status" className="text-sm">
        {error || "Carregando configuração…"}
      </p>
    );
  return (
    <div className="space-y-3">
      <label className="flex items-center justify-between gap-3 text-sm">
        Habilitar transcrição de chamadas
        <Switch
          checked={value.enabled}
          onCheckedChange={(enabled) => setValue({ ...value, enabled })}
        />
      </label>
      {value.enabled && (
        <>
          <Field label="Provedor">
            <Select
              value={value.provider}
              onChange={(e) =>
                setValue({
                  ...value,
                  provider: e.target.value,
                  connection_id: null,
                  model: e.target.value === "OPENAI" ? "gpt-transcribe" : null,
                })
              }
            >
              <option value="NATIVE">Nativo — TRIXUS</option>
              <option value="OPENAI">Conexão de IA — OpenAI</option>
            </Select>
          </Field>
          {value.provider === "OPENAI" && (
            <>
              <Field label="Conexão de IA" labelSuffix={<span className="text-red-600">*</span>}>
                <Select
                  value={value.connection_id ?? ""}
                  onChange={(e) => setValue({ ...value, connection_id: e.target.value })}
                >
                  <option value="">Selecione uma conexão</option>
                  {value.connections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Modelo de transcrição"
                labelSuffix={<span className="text-red-600">*</span>}
              >
                <Select
                  value={value.model ?? "gpt-transcribe"}
                  onChange={(e) => setValue({ ...value, model: e.target.value })}
                >
                  {value.models.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Select>
              </Field>
              <p className="text-xs text-amber-700">
                Os trechos autorizados serão enviados à OpenAI usando sua conexão. O provedor pode
                cobrar pelo processamento. Alterar o provedor exige novas autorizações.
              </p>
            </>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Idioma">
              <Select
                value={value.language}
                onChange={(e) =>
                  setValue({ ...value, language: e.target.value as Settings["language"] })
                }
              >
                <option value="pt">Português</option>
                <option value="en">Inglês</option>
                <option value="es">Espanhol</option>
                <option value="auto">Detectar automaticamente</option>
              </Select>
            </Field>
            <Field label="Manter transcrições por (dias)">
              <NumberInput
                min={1}
                max={365}
                value={value.retention_days}
                onChange={(e) => setValue({ ...value, retention_days: Number(e.target.value) })}
              />
            </Field>
          </div>
          <label className="flex items-center justify-between gap-3 text-sm">
            Solicitar transcrição ao iniciar a chamada
            <Switch
              checked={value.automatic}
              onCheckedChange={(automatic) => setValue({ ...value, automatic })}
            />
          </label>
        </>
      )}
      <p className="call-transcription-notice rounded-xl bg-blue-50 p-3 text-xs text-blue-700">
        A transcrição exige autorização de todos os participantes. O TRIXUS não armazena gravação de
        áudio ou vídeo. A conexão escolhida será informada aos participantes antes da autorização.
      </p>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <div className="flex justify-end">
        <Button
          title="Salvar configuração de transcrição"
          disabled={busy}
          onClick={() => void save()}
        >
          Salvar configuração
        </Button>
      </div>
    </div>
  );
}
