import { RealtimeTransportModule } from "./realtime.module";
import { startOwnedServiceApplication } from "./owned-http-application";
if (require.main === module)
  void startOwnedServiceApplication(
    "realtime",
    RealtimeTransportModule,
    Number(process.env.TRIXUS_REALTIME_PORT ?? 3123),
    "verifier",
    { bodyLimit: "100mb", urlencoded: true },
  )
    .then(async (app) =>
      process.stdout.write(JSON.stringify({ service: "realtime", url: await app.getUrl() }) + "\n"),
    )
    .catch(() => {
      process.stderr.write("Prepared service could not start.\n");
      process.exitCode = 1;
    });
