import { Module } from "@nestjs/common";
import { RealtimeProcessorModule } from "./realtime-processor.module";
import { startServiceApplication } from "./http-application";
import { startOwnedProcessor } from "../processing/start-owned-processor";
if (
  process.env.TRIXUS_REALTIME_INTENT_PROCESSOR_ENABLED === "true" &&
  process.env.TRIXUS_EVENT_LEDGER_ENABLED !== "true"
)
  throw Error("REALTIME_LEDGER_REQUIRED");
export function admittedRealtimeProcessorModule(gate: () => boolean) {
  @Module({ imports: [RealtimeProcessorModule.register(gate)] })
  class AdmittedRealtimeProcessorModule {}
  return AdmittedRealtimeProcessorModule;
}
if (require.main === module)
  void startOwnedProcessor(["realtime.events"], (admission) =>
    startServiceApplication(
      admittedRealtimeProcessorModule(() => admission.canStartWork()),
      Number(process.env.TRIXUS_REALTIME_PROCESSOR_PORT ?? 0),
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
        JSON.stringify({ service: "realtime-processor", url: await app.getUrl() }) + "\n",
      ),
    )
    .catch(() => {
      process.stderr.write("Processor could not start.\n");
      process.exitCode = 1;
    });
