import { LoginMetricsProcessorModule } from "./login-metrics-processor.module";
import { startServiceApplication } from "./http-application";
import { startOwnedProcessor } from "../processing/start-owned-processor";
if (require.main === module)
  void startOwnedProcessor(["identity.metrics"], () =>
    startServiceApplication(
      LoginMetricsProcessorModule,
      Number(process.env.TRIXUS_LOGIN_METRICS_PROCESSOR_PORT ?? 0),
      "verifier",
      { bodyLimit: "100mb", urlencoded: true, managedShutdown: true },
    ),
  )
    .then(async ({ app }) =>
      process.stdout.write(
        JSON.stringify({ service: "login-metrics-processor", url: await app.getUrl() }) + "\n",
      ),
    )
    .catch(() => {
      process.stderr.write("Processor could not start.\n");
      process.exitCode = 1;
    });
