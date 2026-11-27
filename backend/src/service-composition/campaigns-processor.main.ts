import { CampaignsProcessorModule } from "./campaigns-processor.module";
import { startServiceApplication } from "./http-application";
import { startOwnedProcessor } from "../processing/start-owned-processor";
if (require.main === module)
  void startOwnedProcessor(["campaigns.dispatch"], () =>
    startServiceApplication(
      CampaignsProcessorModule,
      Number(process.env.TRIXUS_CAMPAIGNS_PROCESSOR_PORT ?? 0),
      "verifier",
      { bodyLimit: "100mb", urlencoded: true, managedShutdown: true },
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
