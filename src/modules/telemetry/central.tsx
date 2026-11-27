import * as React from "react";
import { AppShell, PageContainer } from "@/components/app-shell";
import { TelemetryPage } from "./page";
import { useTelemetryAccess } from "./access";
export function TelemetryCentral() {
  const access = useTelemetryAccess();
  return (
    <AppShell>
      <PageContainer>
        <TelemetryPage key={access.key} licensed={access.licensed} />
      </PageContainer>
    </AppShell>
  );
}
