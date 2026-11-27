import { LoginMetricsCollectorModule } from "./login-metrics-collector.module";
import { startOwnedServiceApplication } from "./owned-http-application";
if (require.main === module)
  void startOwnedServiceApplication(
    "login-metrics-collector",
    LoginMetricsCollectorModule,
    Number(process.env.TRIXUS_LOGIN_METRICS_COLLECTOR_PORT ?? 0),
    "verifier",
    { bodyLimit: "100mb", urlencoded: true },
  )
    .then(async (app) =>
      process.stdout.write(
        JSON.stringify({ service: "login-metrics-collector", url: await app.getUrl() }) + "\n",
      ),
    )
    .catch(() => {
      process.stderr.write("Service could not start.\n");
      process.exitCode = 1;
    });
