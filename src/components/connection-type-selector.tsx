import { Infinity as InfinityIcon, MessageCircle } from "lucide-react";
import { InfoTooltip } from "@/components/info-tooltip";

export function ConnectionTypeSelector({
  value,
  onChange,
  disabled = false,
}: {
  value: "qr-code" | "meta";
  onChange: (value: "qr-code" | "meta") => void;
  disabled?: boolean;
}) {
  return (
    <fieldset disabled={disabled}>
      <legend className="mb-2.5 flex items-center gap-2 text-sm font-semibold">
        Tipo de conexão
        <InfoTooltip label="tipo de conexão">
          Escolha como conectar o WhatsApp: QR Code pelo celular ou API Oficial da Meta.
        </InfoTooltip>
      </legend>
      <div className="grid grid-cols-2 gap-3">
        {(["qr-code", "meta"] as const).map((type) => (
          <button
            key={type}
            type="button"
            aria-pressed={value === type}
            disabled={disabled}
            onClick={() => onChange(type)}
            data-selected={value === type}
            className="group flex min-h-32 flex-col items-center justify-center rounded-xl border border-border bg-surface-1 p-3 text-center outline-none transition hover:border-emerald-500 hover:bg-emerald-500/10 focus-visible:border-emerald-500 data-[selected=true]:border-emerald-500 data-[selected=true]:bg-emerald-500/10 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-36 sm:p-4"
          >
            <span className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-surface-3 text-muted-foreground transition group-hover:bg-emerald-500 group-hover:text-white group-data-[selected=true]:bg-emerald-500 group-data-[selected=true]:text-white">
              {type === "qr-code" ? (
                <MessageCircle className="h-6 w-6" aria-hidden="true" />
              ) : (
                <InfinityIcon className="h-7 w-7" aria-hidden="true" />
              )}
            </span>
            <span className="text-base font-semibold">
              {type === "qr-code" ? "QR Code" : "API Oficial"}
            </span>
            <span className="mt-0.5 text-sm text-muted-foreground">
              {type === "qr-code" ? "Conexão via celular" : "Meta Business"}
            </span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}
