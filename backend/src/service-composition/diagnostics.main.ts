import { startDiagnosticsApplication } from "./diagnostics.application";

// Separate opt-in entrypoint. Importing the factory never starts a listener.
if (require.main === module) {
  const value = process.env.TRIXUS_DIAGNOSTICS_PORT;
  const port = value === undefined ? 0 : Number(value);
  void startDiagnosticsApplication(port)
    .then(async (app) => {
      app.enableShutdownHooks();
      process.stdout.write(
        `${JSON.stringify({ event: "diagnostics.listening", url: await app.getUrl() })}\n`,
      );
    })
    .catch(() => {
      process.stderr.write("Diagnostics could not start.\n");
      process.exitCode = 1;
    });
}
