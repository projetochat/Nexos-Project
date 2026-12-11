import { Module } from "@nestjs/common";
import type { ProcessorAdmission } from "../processing/ownership-admission";
import { CampaignsProcessorModule } from "./campaigns-processor.module";
import { startServiceApplication } from "./http-application";
import { startOwnedProcessor } from "../processing/start-owned-processor";
export function admittedCampaignsProcessorModule(admission: ProcessorAdmission) {
  @Module({ imports: [CampaignsProcessorModule.register(admission)] })
  class AdmittedCampaignsProcessorModule {}
  return AdmittedCampaignsProcessorModule;
}
if (require.main === module)
  void startOwnedProcessor(["campaigns.dispatch"], (admission) =>
    startServiceApplication(
      admittedCampaignsProcessorModule(admission),
      Number(process.env.TRIXUS_CAMPAIGNS_PROCESSOR_PORT ?? 0),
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
        JSON.stringify({ service: "campaigns-processor", url: await app.getUrl() }) + "\n",
      ),
    )
    .catch(() => {
      process.stderr.write("Processor could not start.\n");
      process.exitCode = 1;
    });
