import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { TelemetryDashboard } from "@/modules/telemetry/dashboard";
export const Route = createFileRoute("/telemetria_/relatorios")({
  component: () => (
    <AppShell>
      <TelemetryDashboard reports />
    </AppShell>
  ),
});
