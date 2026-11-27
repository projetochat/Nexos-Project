import { TicketsProcessorModule } from "./tickets-processor.module";
import { startServiceApplication } from "./http-application";
import { startOwnedProcessor } from "../processing/start-owned-processor";
if (require.main === module)
  void startOwnedProcessor(
    [
      "tickets.events",
      "tickets.email",
      "tickets.cleanup",
      "tickets.rescan",
      "tickets.reconciliation",
    ],
    () =>
      startServiceApplication(
        TicketsProcessorModule,
        Number(process.env.TRIXUS_TICKETS_PROCESSOR_PORT ?? 0),
        "verifier",
        { bodyLimit: "100mb", urlencoded: true, managedShutdown: true },
      ),
  )
    .then(async ({ app }) =>
      process.stdout.write(
        JSON.stringify({ service: "tickets-processor", url: await app.getUrl() }) + "\n",
      ),
    )
    .catch(() => {
      process.stderr.write("Processor could not start.\n");
      process.exitCode = 1;
    });
