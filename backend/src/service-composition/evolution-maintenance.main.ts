import { Module } from "@nestjs/common";
import { EvolutionMaintenanceModule } from "./evolution-maintenance.module";
import { startServiceApplication } from "./http-application";
import { startOwnedProcessor } from "../processing/start-owned-processor";
export function admittedEvolutionMaintenanceModule(gate: () => boolean) {
  @Module({ imports: [EvolutionMaintenanceModule.register(gate)] })
  class AdmittedEvolutionMaintenanceModule {}
  return AdmittedEvolutionMaintenanceModule;
}
if (require.main === module)
  void startOwnedProcessor(["evolution.reconciliation"], (admission) =>
    startServiceApplication(
      admittedEvolutionMaintenanceModule(() => admission.canStartWork()),
      Number(process.env.TRIXUS_EVOLUTION_MAINTENANCE_PORT ?? 0),
      "verifier",
      {
        bodyLimit: "100mb",
        urlencoded: true,
        managedShutdown: true,
        ownershipAdmission: () => admission.canStartWork(),
      },
    ),
  )
    .then(async ({ app }) =>
      process.stdout.write(
        JSON.stringify({ service: "evolution-maintenance", url: await app.getUrl() }) + "\n",
      ),
    )
    .catch(() => {
      process.stderr.write("Processor could not start.\n");
      process.exitCode = 1;
    });
