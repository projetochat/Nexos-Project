import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
/** Native device selection stays separate from the microphone/camera toggle. */
export function CallDeviceMenu({
  children,
  kind,
  devices,
  value,
  disabled,
  onChange,
}: {
  children: ReactNode;
  kind: "audio" | "video";
  devices: MediaDeviceInfo[];
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const label = kind === "audio" ? "microfone" : "câmera";
  const available = devices.filter(
    (device) => device.kind === (kind === "audio" ? "audioinput" : "videoinput"),
  );
  return (
    <div className="call-device-control">
      {children}
      <label className="call-device-arrow" title={`Selecionar ${label}`}>
        <ChevronDown size={14} aria-hidden="true" />
        <select
          aria-label={`Selecionar ${label}`}
          title={`Selecionar ${label}`}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">
            {available.length ? "Padrão do dispositivo" : "Dispositivo não encontrado"}
          </option>
          {available.map((device, index) => (
            <option key={device.deviceId || index} value={device.deviceId}>
              {device.label || `${kind === "audio" ? "Microfone" : "Câmera"} ${index + 1}`}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
