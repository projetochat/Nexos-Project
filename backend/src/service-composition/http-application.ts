import { captureMetaRawBody } from "../messaging/meta/meta-raw-body";
import { registerConfiguredDependencyProbes } from "../health/configured-dependency-probes";
import { ServiceReadiness, ServiceReadinessModule } from "../health/service-readiness.module";
import { LivenessModule } from "../health/liveness.module";
import { TokenCodec } from "../auth/token-codec";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import "reflect-metadata";
import { ValidationPipe, type Type } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { Module } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import helmet from "helmet";
import type { Express } from "express";
import { ApiExceptionFilter } from "../common/api-exception.filter";
import { requestObservability } from "../common/request-observability.middleware";
import { TechnicalTelemetry, technicalTelemetry } from "../common/technical-telemetry";
import { metricsExporter } from "../common/metrics-exporter";
import { ownershipHttpAdmission } from "./ownership-http-admission";

export type ServiceHttpOptions = {
  bodyLimit?: string;
  urlencoded?: boolean;
  managedShutdown?: boolean;
  ownershipAdmission?: () => boolean;
};

export async function createServiceApplication(
  domainModule: Type<unknown>,
  options: ServiceHttpOptions = {},
) {
  const exporter =
    process.env.TRIXUS_TECHNICAL_METRICS_ENABLED === "true"
      ? metricsExporter(process.env.TRIXUS_METRICS_TOKEN ?? "", () =>
          app.get(ServiceReadiness).snapshot(),
        )
      : undefined;
  @Module({
    providers: [{ provide: TechnicalTelemetry, useValue: technicalTelemetry }],
    imports: [
      ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
      ServiceReadinessModule,
      LivenessModule,
      domainModule,
    ],
  })
  class ServiceApplicationModule {}
  const app = await NestFactory.create<NestExpressApplication>(ServiceApplicationModule, {
    bodyParser: false,
  });
  registerConfiguredDependencyProbes(app.get(ServiceReadiness), process.env);
  app.use(helmet());
  app.use(requestObservability);
  const origins = (process.env.FRONTEND_ORIGIN ?? "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.enableCors({
    origin: (origin, callback) =>
      callback(
        origin && !origins.includes(origin) ? new Error("Origin not allowed by CORS") : null,
        !origin || origins.includes(origin),
      ),
    credentials: true,
  });
  app.use(ownershipHttpAdmission(options.ownershipAdmission));
  if (exporter) {
    const server: Express = app.getHttpAdapter().getInstance();
    server.get("/internal/metrics", exporter);
  }
  app.useBodyParser("json", { limit: options.bodyLimit ?? "1mb", verify: captureMetaRawBody });
  if (options.urlencoded)
    app.useBodyParser("urlencoded", { extended: true, limit: options.bodyLimit ?? "1mb" });
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new ApiExceptionFilter());
  app.setGlobalPrefix("api");
  return app;
}

export async function startServiceApplication(
  domainModule: Type<unknown>,
  port: number,
  tokenRole: "issuer" | "verifier" = "issuer",
  options: ServiceHttpOptions = {},
) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("Invalid service port.");
  for (const key of ["DATABASE_URL"]) {
    if (!process.env[key]) throw new Error(`Missing explicit service setting: ${key}`);
  }
  const url = new URL(process.env.DATABASE_URL!);
  if (!["postgres:", "postgresql:"].includes(url.protocol))
    throw new Error("Invalid service database protocol.");
  new TokenCodec(new JwtService(), new ConfigService(process.env)).validate(
    tokenRole,
    process.env.NODE_ENV === "production",
  );
  const host = process.env.TRIXUS_SERVICE_HOST ?? "127.0.0.1";
  if (!["127.0.0.1", "0.0.0.0"].includes(host)) throw new Error("Invalid explicit service host.");
  const app = await createServiceApplication(domainModule, options);
  try {
    await app.listen(port, host);
    if (!options.managedShutdown) app.enableShutdownHooks();
    return app;
  } catch (error) {
    await app.close();
    throw error;
  }
}
