import { Module } from "@nestjs/common";
import { LoginMetricsProcessorModule } from "./login-metrics-processor.module";
import { startServiceApplication } from "./http-application";
import { startOwnedProcessor } from "../processing/start-owned-processor";
export function admittedLoginMetricsProcessorModule(gate: () => boolean) {
  @Module({ imports: [LoginMetricsProcessorModule.register(gate)] })
  class AdmittedLoginMetricsProcessorModule {}
  return AdmittedLoginMetricsProcessorModule;
}
if (require.main === module)
  void startOwnedProcessor(["identity.metrics"], (admission) =>
    startServiceApplication(
      admittedLoginMetricsProcessorModule(() => admission.canStartWork()),
      Number(process.env.TRIXUS_LOGIN_METRICS_PROCESSOR_PORT ?? 0),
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
        JSON.stringify({ service: "login-metrics-processor", url: await app.getUrl() }) + "\n",
      ),
    )
    .catch(() => {
      process.stderr.write("Processor could not start.\n");
      process.exitCode = 1;
    });
