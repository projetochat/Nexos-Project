import { TicketsApiModule } from "./tickets.module";
import { startOwnedServiceApplication } from "./owned-http-application";

if (require.main === module) {
  void startOwnedServiceApplication(
    "tickets",
    TicketsApiModule,
    Number(process.env.TRIXUS_TICKETS_PORT ?? 0),
    "verifier",
    {
      bodyLimit: process.env.TRIXUS_HTTP_BODY_LIMIT ?? "100mb",
      urlencoded: true,
    },
  )
    .then(async (app) =>
      process.stdout.write(`${JSON.stringify({ service: "tickets", url: await app.getUrl() })}\n`),
    )
    .catch(() => {
      process.stderr.write("Tickets service could not start.\n");
      process.exitCode = 1;
    });
}
