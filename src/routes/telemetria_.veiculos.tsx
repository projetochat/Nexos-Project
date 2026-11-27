import { createFileRoute } from "@tanstack/react-router";
import { TelemetryResources } from "@/modules/telemetry/resources";
export const Route = createFileRoute("/telemetria_/veiculos")({
  component: () => <TelemetryResources kind="vehicles" />,
});
