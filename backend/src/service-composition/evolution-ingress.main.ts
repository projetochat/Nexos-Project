import { EvolutionIngressModule } from "./evolution-ingress.module";
import { startOwnedServiceApplication } from "./owned-http-application";
if (require.main === module)
  void startOwnedServiceApplication(
    "evolution-ingress",
    EvolutionIngressModule,
    Number(process.env.TRIXUS_EVOLUTION_INGRESS_PORT ?? 3122),
    "verifier",
    { bodyLimit: "100mb", urlencoded: true },
  )
    .then(async (app) =>
      process.stdout.write(
        JSON.stringify({ service: "evolution-ingress", url: await app.getUrl() }) + "\n",
      ),
    )
    .catch(() => {
      process.stderr.write("Prepared service could not start.\n");
      process.exitCode = 1;
    });
