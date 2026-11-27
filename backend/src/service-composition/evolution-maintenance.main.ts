import { EvolutionMaintenanceModule } from "./evolution-maintenance.module";
import { startServiceApplication } from "./http-application";
import { startOwnedProcessor } from "../processing/start-owned-processor";
if (require.main === module)
  void startOwnedProcessor(["evolution.reconciliation"], () =>
    startServiceApplication(
      EvolutionMaintenanceModule,
      Number(process.env.TRIXUS_EVOLUTION_MAINTENANCE_PORT ?? 0),
      "verifier",
      { bodyLimit: "100mb", urlencoded: true, managedShutdown: true },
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
