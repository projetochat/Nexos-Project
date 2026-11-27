import { TelemetryModule } from "../telemetry/telemetry.module";
import { startOwnedServiceApplication } from "./owned-http-application";

if (require.main === module) {
  void startOwnedServiceApplication(
    "telemetry",
    TelemetryModule,
    Number(process.env.TRIXUS_TELEMETRY_PORT ?? 0),
    "verifier",
  )
    .then(async (app) =>
      process.stdout.write(
        `${JSON.stringify({ service: "telemetry", url: await app.getUrl() })}\n`,
      ),
    )
    .catch(() => {
      process.stderr.write("Telemetry service could not start.\n");
      process.exitCode = 1;
    });
}
