import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import helmet from "helmet";
import { LivenessModule } from "../health/liveness.module";

/** Does not load .env, AppModule, readiness providers, workers or business routes. */
export async function createDiagnosticsApplication() {
  const app = await NestFactory.create<NestExpressApplication>(LivenessModule, {
    logger: false,
    bodyParser: false,
  });
  app.use(helmet());
  app.setGlobalPrefix("api");
  return app;
}

export async function startDiagnosticsApplication(port = 0) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error("Diagnostics port must be an integer between 0 and 65535.");
  }
  const app = await createDiagnosticsApplication();
  try {
    await app.listen(port, "127.0.0.1");
    return app;
  } catch (error) {
    await app.close();
    throw error;
  }
}
