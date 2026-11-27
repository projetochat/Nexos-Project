import { createFileRoute } from "@tanstack/react-router";
import { TelemetryCentral } from "@/modules/telemetry/central";
export const Route = createFileRoute("/telemetria")({ component: TelemetryCentral });
