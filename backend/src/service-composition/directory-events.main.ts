import { DirectoryEventsModule } from "./directory-events.module";
import { startServiceApplication } from "./http-application";
import { startOwnedProcessor } from "../processing/start-owned-processor";
if (require.main === module)
  void startOwnedProcessor(["directory.events"], () =>
    startServiceApplication(
      DirectoryEventsModule,
      Number(process.env.TRIXUS_DIRECTORY_EVENTS_PORT ?? 0),
      "verifier",
      { bodyLimit: "100mb", urlencoded: true, managedShutdown: true },
    ),
  )
    .then(async ({ app }) =>
      process.stdout.write(
        JSON.stringify({ service: "directory-events", url: await app.getUrl() }) + "\n",
      ),
    )
    .catch(() => {
      process.stderr.write("Processor could not start.\n");
      process.exitCode = 1;
    });
