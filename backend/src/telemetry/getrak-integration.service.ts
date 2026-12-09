import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import { Prisma } from "../generated/prisma";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import { assertInternal } from "./telemetry-domain";
import {
  GetrakCredentialsService,
  validateCredentials,
  type GetrakCredentials,
} from "./getrak-credentials.service";
import {
  openGetrakRealtimeStream,
  parseSse,
  probeGetrakRealtime,
  requestGetrakToken,
} from "./getrak-realtime.client";
import { getrakQuarantineIdentity, normalizeGetrakOccurrence } from "./getrak-event";
import { ingest } from "./telemetry-store";
import { PostgresTelemetryStore } from "./telemetry-postgres";
import { telemetryDirectoryPort } from "./telemetry-directory";

function safeGetrakFailure(error: unknown) {
  const errorClass =
    error instanceof Error && /^[A-Za-z][A-Za-z0-9]{0,63}$/.test(error.constructor.name)
      ? error.constructor.name
      : "UnknownError";
  let status: number | undefined;
  let code: string | undefined;
  let upstreamStatus: number | undefined;
  let databaseCode: string | undefined;
  if (error instanceof HttpException) {
    status = error.getStatus();
    const response = error.getResponse();
    if (
      response &&
      typeof response === "object" &&
      "code" in response &&
      typeof response.code === "string"
    )
      code = response.code;
    if (
      response &&
      typeof response === "object" &&
      "causeCode" in response &&
      typeof response.causeCode === "string"
    )
      code = response.causeCode;
    if (
      response &&
      typeof response === "object" &&
      "status" in response &&
      typeof response.status === "number"
    )
      upstreamStatus = response.status;
  }
  if (!code && error instanceof Error && /^[A-Z][A-Z0-9_]{1,79}$/.test(error.message))
    code = error.message;
  if (
    !code &&
    error &&
    typeof error === "object" &&
    "code" in error &&
    typeof error.code === "string"
  )
    code = error.code;
  if (
    error &&
    typeof error === "object" &&
    "meta" in error &&
    error.meta &&
    typeof error.meta === "object" &&
    "code" in error.meta &&
    typeof error.meta.code === "string" &&
    /^[A-Z0-9_]{1,16}$/.test(error.meta.code)
  )
    databaseCode = error.meta.code;
  return {
    errorClass,
    ...(status ? { status } : {}),
    ...(upstreamStatus ? { upstreamStatus } : {}),
    ...(databaseCode ? { databaseCode } : {}),
    code: code && /^[A-Z][A-Z0-9_]{1,79}$/.test(code) ? code : "UNCLASSIFIED",
  };
}

@Injectable()
export class GetrakIntegrationService implements OnModuleInit, OnModuleDestroy {
  private readonly consumers = new Map<
    string,
    { tenantId: string; integrationId: string; controller: AbortController; task: Promise<void> }
  >();
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    private readonly credentials: GetrakCredentialsService,
    private readonly config: ConfigService,
  ) {}

  async onModuleInit() {
    if (this.config.get<string>("GETRAK_REALTIME_ENABLED") !== "true") return;
    const rows = await this.db.$queryRaw<
      Array<{ tenant_id: string; integration_id: string; data: Record<string, unknown> }>
    >(
      Prisma.sql`SELECT i.tenant_id,i.id integration_id,i.data FROM trixus_telemetry.integrations i JOIN trixus_telemetry.integration_credentials c ON c.tenant_id=i.tenant_id AND c.integration_id=i.id WHERE i.data->>'provider'='getrak' AND i.data->>'active'='true'`,
    );
    for (const row of rows) this.startConsumer(row.tenant_id, row.integration_id, row.data);
  }

  async onModuleDestroy() {
    const running = [...this.consumers.values()];
    for (const item of running) item.controller.abort();
    await Promise.allSettled(running.map((item) => item.task));
    this.consumers.clear();
  }

  async saveCredentials(id: string, raw: unknown, current: AuthenticatedUser) {
    this.assertConfigure(current);
    const credentials = validateCredentials(raw);
    await this.integration(id, current.tenantId);
    const box = this.credentials.seal(credentials, current.tenantId, id);
    await this.db.$executeRaw(
      Prisma.sql`INSERT INTO trixus_telemetry.integration_credentials(tenant_id,integration_id,version,iv,auth_tag,ciphertext,updated_at) VALUES(${current.tenantId},${id},${box.version},${box.iv},${box.tag},${box.ciphertext},now()) ON CONFLICT(tenant_id,integration_id) DO UPDATE SET version=EXCLUDED.version,iv=EXCLUDED.iv,auth_tag=EXCLUDED.auth_tag,ciphertext=EXCLUDED.ciphertext,updated_at=now()`,
    );
    return { id, credentialConfigured: true };
  }

  async removeCredentials(id: string, current: AuthenticatedUser) {
    this.assertConfigure(current);
    const integration = await this.integrationData(id, current.tenantId);
    if (integration.active === true) await this.stopReceiving(id, current);
    await this.db.$executeRaw(
      Prisma.sql`DELETE FROM trixus_telemetry.integration_credentials WHERE tenant_id=${current.tenantId} AND integration_id=${id}`,
    );
    await this.db.$executeRaw(
      Prisma.sql`UPDATE trixus_telemetry.integrations SET data=jsonb_set(jsonb_set(data,'{active}','false'::jsonb,true),'{connectionStatus}','"not_tested"'::jsonb,true) WHERE tenant_id=${current.tenantId} AND id=${id}`,
    );
    return { id, credentialConfigured: false };
  }

  async testConnection(
    id: string,
    filters: { clientId?: string; vehicleId?: string },
    current: AuthenticatedUser,
  ) {
    this.assertConfigure(current);
    this.assertRuntimeEnabled();
    await this.integration(id, current.tenantId);
    const rows = await this.db.$queryRaw<
      Array<{ version: number; iv: string; auth_tag: string; ciphertext: string }>
    >(
      Prisma.sql`SELECT version,iv,auth_tag,ciphertext FROM trixus_telemetry.integration_credentials WHERE tenant_id=${current.tenantId} AND integration_id=${id}`,
    );
    if (!rows[0]) throw new BadRequestException({ code: "GETRAK_CREDENTIALS_NOT_CONFIGURED" });
    const row = rows[0];
    const credentials = this.credentials.open(
      { version: row.version as 1, iv: row.iv, tag: row.auth_tag, ciphertext: row.ciphertext },
      current.tenantId,
      id,
    );
    try {
      const result = await probeGetrakRealtime(credentials, filters);
      await this.setConnectionStatus(current.tenantId, id, "test_succeeded");
      return { ...result, checkedAt: new Date().toISOString() };
    } catch (error) {
      await this.setConnectionStatus(current.tenantId, id, "error");
      throw error;
    }
  }

  async startReceiving(id: string, current: AuthenticatedUser) {
    this.assertConfigure(current);
    this.assertRuntimeEnabled();
    const integration = await this.integrationData(id, current.tenantId);
    const filters = this.filters(integration);
    const secret = await this.readCredentials(id, current.tenantId);
    const active = { ...integration, active: true };
    await this.db.$executeRaw(
      Prisma.sql`UPDATE trixus_telemetry.integrations SET data=jsonb_set(jsonb_set(data,'{active}','true'::jsonb,true),'{connectionStatus}','"reconnecting"'::jsonb,true) WHERE tenant_id=${current.tenantId} AND id=${id}`,
    );
    this.startConsumer(current.tenantId, id, active, secret, filters);
    return { id, active: true, connectionStatus: "reconnecting" as const };
  }

  async stopReceiving(id: string, current: AuthenticatedUser) {
    this.assertConfigure(current);
    await this.integrationData(id, current.tenantId);
    const key = this.consumerKey(current.tenantId, id),
      running = this.consumers.get(key);
    running?.controller.abort();
    await running?.task;
    await this.db.$executeRaw(
      Prisma.sql`UPDATE trixus_telemetry.integrations SET data=jsonb_set(jsonb_set(data,'{active}','false'::jsonb,true),'{connectionStatus}','"stopped"'::jsonb,true) WHERE tenant_id=${current.tenantId} AND id=${id}`,
    );
    return { id, active: false, connectionStatus: "stopped" as const };
  }

  private startConsumer(
    tenantId: string,
    id: string,
    data: Record<string, unknown>,
    providedCredentials?: GetrakCredentials,
    providedFilters?: { clientId: string; vehicleId: string; timeZone: string },
  ) {
    const key = this.consumerKey(tenantId, id);
    if (this.consumers.has(key)) return;
    const controller = new AbortController();
    const task = this.consume(
      tenantId,
      id,
      data,
      controller.signal,
      providedCredentials,
      providedFilters,
    ).finally(() => {
      if (this.consumers.get(key)?.controller === controller) this.consumers.delete(key);
    });
    this.consumers.set(key, { tenantId, integrationId: id, controller, task });
  }

  private async consume(
    tenantId: string,
    id: string,
    data: Record<string, unknown>,
    signal: AbortSignal,
    providedCredentials?: GetrakCredentials,
    providedFilters?: { clientId: string; vehicleId: string; timeZone: string },
  ) {
    let delayMs = 1000;
    while (!signal.aborted) {
      let token = "";
      let stage = "credentials";
      try {
        const filters = providedFilters ?? this.filters(data);
        const credentials = providedCredentials ?? (await this.readCredentials(id, tenantId));
        stage = "token";
        token = (await requestGetrakToken(credentials)).accessToken;
        // Keep the continuous SSE subscription on the same pinned HTTPS relay
        // used by the successful credential probe; telemetry has no direct egress.
        stage = "subscribe";
        const response = await openGetrakRealtimeStream(token, filters, undefined, signal);
        if (!response.body) throw new Error("GETRAK_STREAM_BODY_MISSING");
        await this.setConnectionStatus(tenantId, id, "streaming");
        stage = "stream";
        delayMs = 1000;
        for await (const message of parseSse(response.body, undefined, () => {
          void this.db
            .$executeRaw(
              Prisma.sql`UPDATE trixus_telemetry.integrations SET data=jsonb_set(data,'{lastPingAt}',to_jsonb(${new Date().toISOString()}::text),true) WHERE tenant_id=${tenantId} AND id=${id}`,
            )
            .catch(() => undefined);
        })) {
          if (signal.aborted) break;
          if (message.event !== "telemetry") continue;
          stage = "event";
          await this.receiveEvent(tenantId, id, filters, message.data);
          stage = "stream";
        }
        if (!signal.aborted) throw new Error("GETRAK_STREAM_ENDED");
      } catch (error) {
        if (signal.aborted) break;
        const failure = safeGetrakFailure(error);
        if (
          error instanceof UnauthorizedException ||
          error instanceof BadRequestException ||
          error instanceof ServiceUnavailableException
        ) {
          process.stderr.write(
            `GETRAK_RECEIVER_STOPPED:${JSON.stringify({ ...failure, stage })}\n`,
          );
          await this.db
            .$executeRaw(
              Prisma.sql`UPDATE trixus_telemetry.integrations SET data=jsonb_set(jsonb_set(data,'{active}','false'::jsonb,true),'{connectionStatus}','"error"'::jsonb,true) WHERE tenant_id=${tenantId} AND id=${id}`,
            )
            .catch(() => undefined);
          return;
        }
        process.stderr.write(
          `GETRAK_RECEIVER_RETRY:${JSON.stringify({ ...failure, stage, delayMs })}\n`,
        );
        await this.setConnectionStatus(tenantId, id, "reconnecting").catch(() => undefined);
        await wait(delayMs, signal);
        delayMs = Math.min(delayMs * 2, 30_000);
      } finally {
        token = "";
      }
    }
  }

  private async receiveEvent(
    tenantId: string,
    integrationId: string,
    filters: { clientId: string; vehicleId: string; timeZone: string },
    raw: string,
  ) {
    let payload: unknown;
    try {
      payload = JSON.parse(raw);
    } catch {
      await this.quarantine(
        tenantId,
        integrationId,
        `invalid-${createHash("sha256").update(raw.slice(0, 256_000)).digest("hex")}`,
        "INVALID_JSON",
      );
      return;
    }
    const envelope =
      payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
    if (envelope.action !== "occurrence:new") return;
    try {
      const event = normalizeGetrakOccurrence({
        tenantId,
        integrationId,
        payload,
        receivedAt: new Date().toISOString(),
        ...filters,
      });
      await ingest(new PostgresTelemetryStore(this.db, telemetryDirectoryPort), event);
      await this.db.$executeRaw(
        Prisma.sql`UPDATE trixus_telemetry.integrations SET data=jsonb_set(data,'{lastSyncAt}',to_jsonb(${new Date().toISOString()}::text),true) WHERE tenant_id=${tenantId} AND id=${integrationId}`,
      );
    } catch (error) {
      const reason =
        error instanceof Error && /^GETRAK_[A-Z_]+$/.test(error.message)
          ? error.message.slice(7)
          : "EVENT_REJECTED";
      await this.quarantine(tenantId, integrationId, getrakQuarantineIdentity(payload), reason);
    }
  }

  private async quarantine(
    tenantId: string,
    integrationId: string,
    externalId: string,
    reason: string,
  ) {
    const key = createHash("sha256")
      .update(JSON.stringify([tenantId, integrationId, "getrak", externalId]))
      .digest("hex");
    const event = {
      tenantId,
      integrationId,
      provider: "getrak",
      externalId,
      receivedAt: new Date().toISOString(),
    };
    await this.db.$executeRaw(
      Prisma.sql`INSERT INTO trixus_telemetry.events AS existing(tenant_id,event_key,integration_id,event_data,quarantine_reason) VALUES(${tenantId},${key},${integrationId},${JSON.stringify(event)}::jsonb,${reason}) ON CONFLICT(tenant_id,event_key) DO UPDATE SET quarantine_reason=coalesce(existing.quarantine_reason,EXCLUDED.quarantine_reason)`,
    );
  }

  private async readCredentials(id: string, tenantId: string) {
    const rows = await this.db.$queryRaw<
      Array<{ version: number; iv: string; auth_tag: string; ciphertext: string }>
    >(
      Prisma.sql`SELECT version,iv,auth_tag,ciphertext FROM trixus_telemetry.integration_credentials WHERE tenant_id=${tenantId} AND integration_id=${id}`,
    );
    if (!rows[0]) throw new BadRequestException({ code: "GETRAK_CREDENTIALS_NOT_CONFIGURED" });
    const row = rows[0];
    return this.credentials.open(
      { version: row.version as 1, iv: row.iv, tag: row.auth_tag, ciphertext: row.ciphertext },
      tenantId,
      id,
    );
  }

  private async integrationData(id: string, tenantId: string) {
    const rows = await this.db.$queryRaw<Array<{ data: Record<string, unknown> }>>(
      Prisma.sql`SELECT data FROM trixus_telemetry.integrations WHERE tenant_id=${tenantId} AND id=${id}`,
    );
    if (!rows[0]) throw new NotFoundException("Integração não encontrada.");
    if (rows[0].data.provider !== "getrak")
      throw new BadRequestException("Esta operação é exclusiva da integração Getrak.");
    return rows[0].data;
  }

  private filters(data: Record<string, unknown>) {
    const clientId = typeof data.clientId === "string" ? data.clientId.trim() : "";
    const vehicleId = typeof data.vehicleId === "string" ? data.vehicleId.trim() : "";
    const timeZone =
      typeof data.timeZone === "string" && data.timeZone.trim()
        ? data.timeZone.trim()
        : "America/Sao_Paulo";
    if (Boolean(clientId) !== Boolean(vehicleId))
      throw new BadRequestException(
        "Informe ambos os IDs Getrak para filtrar o recebimento ou deixe os dois vazios para receber todos os eventos autorizados.",
      );
    if ([clientId, vehicleId].some((value) => value.length > 191 || /[\r\n]/.test(value)))
      throw new BadRequestException("Filtros Getrak inválidos.");
    try {
      new Intl.DateTimeFormat("en-US", { timeZone }).format(0);
    } catch {
      throw new BadRequestException("O fuso horário da integração não é válido.");
    }
    return { clientId, vehicleId, timeZone };
  }

  private consumerKey(tenantId: string, id: string) {
    return `${tenantId}:${id}`;
  }

  private async integration(id: string, tenantId: string) {
    const rows = await this.db.$queryRaw<Array<{ provider: string }>>(
      Prisma.sql`SELECT data->>'provider' provider FROM trixus_telemetry.integrations WHERE tenant_id=${tenantId} AND id=${id}`,
    );
    if (!rows[0]) throw new NotFoundException("Integração não encontrada.");
    if (rows[0].provider !== "getrak")
      throw new BadRequestException("Esta configuração é exclusiva da integração Getrak.");
    return rows[0];
  }

  private async setConnectionStatus(
    tenantId: string,
    id: string,
    status: "test_succeeded" | "streaming" | "reconnecting" | "error",
  ) {
    const marker =
      status === "test_succeeded" || status === "error" ? "lastTestAt" : "lastObservedAt";
    await this.db.$executeRaw(
      Prisma.sql`UPDATE trixus_telemetry.integrations SET data=jsonb_set(jsonb_set(data,'{connectionStatus}',to_jsonb(${status}::text),true),ARRAY[${marker}],to_jsonb(${new Date().toISOString()}::text),true) WHERE tenant_id=${tenantId} AND id=${id}`,
    );
  }

  private assertConfigure(current: AuthenticatedUser) {
    try {
      assertInternal(current);
    } catch {
      throw new ForbiddenException("Acesso interno obrigatório.");
    }
    if (!(current.permissions ?? []).includes("telemetry.settings.configure"))
      throw new ForbiddenException("Sem acesso para configurar integrações de telemetria.");
  }

  private assertRuntimeEnabled() {
    if (this.config.get<string>("GETRAK_REALTIME_ENABLED") !== "true")
      throw new BadRequestException({ code: "GETRAK_REALTIME_DISABLED" });
  }
}

function wait(ms: number, signal: AbortSignal) {
  if (signal.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done, { once: true });
  });
}
