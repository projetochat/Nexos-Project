import { vehicleCategoryIcon } from "@/modules/telemetry/vehicle-category-icon";
import * as React from "react";
import { Car, Motorbike, Ship, Truck, CarFront } from "lucide-react";
import { telemetryMediaApi } from "@/lib/trixus-api";
import { useTelemetryAccess } from "./access";
import type { TelemetryResource } from "./api";
export type VehiclePhotoDraft = { mimeType: "image/jpeg"; base64: string } | null | undefined;
export function VehicleAvatar({
  record,
  preview,
  size = "sm",
  category,
}: {
  record?: TelemetryResource | null;
  preview?: VehiclePhotoDraft;
  size?: "sm" | "lg";
  category?: string;
}) {
  const access = useTelemetryAccess();
  const key = JSON.stringify([
    access.key,
    record?.id,
    record?.photoRevision,
    record?.hasPhoto,
    preview,
  ]);
  const photoSource = React.useRef({ record, preview });
  photoSource.current = { record, preview };
  const [loaded, setLoaded] = React.useState<{ key: string; url: string } | null>(null);
  React.useEffect(() => {
    const { record, preview } = photoSource.current;
    const abort = new AbortController();
    let url: string | undefined;
    let active = true;
    const load = async () => {
      let blob: Blob;
      if (preview) {
        const bytes = Uint8Array.from(atob(preview.base64), (c) => c.charCodeAt(0));
        blob = new Blob([bytes], { type: "image/jpeg" });
      } else if (preview === null || !record?.hasPhoto || !access.allowed) return;
      else blob = await telemetryMediaApi.vehiclePhoto(record.id, abort.signal);
      if (!active) return;
      url = URL.createObjectURL(blob);
      setLoaded({ key, url });
    };
    void load().catch(() => {
      if (active) setLoaded(null);
    });
    return () => {
      active = false;
      abort.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [key, access.allowed]);
  const src = loaded?.key === key ? loaded.url : undefined;
  const Icon = vehicleCategoryIcon(category ?? String(record?.category ?? ""));
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-primary ${size === "lg" ? "h-28 w-28 bg-gradient-to-br from-indigo-600 to-sky-500 text-white" : "h-10 w-10"}`}
    >
      {src ? (
        <img
          src={src}
          alt={`Foto do veículo ${record?.identification ?? record?.name ?? "selecionado"}`}
          className="h-full w-full object-cover"
          onError={() => setLoaded(null)}
        />
      ) : (
        <Icon className={size === "lg" ? "h-10 w-10" : "h-5 w-5"} aria-hidden="true" />
      )}
    </span>
  );
}
