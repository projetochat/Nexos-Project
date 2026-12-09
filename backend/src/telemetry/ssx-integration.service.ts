import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  UnauthorizedException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import { Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import { assertInternal, TelemetryDomainError } from "./telemetry-domain";
import {
  SsxCredentialsService,
  validateSsxCredentials,
  type SsxCredentials,
} from "./ssx-credentials.service";
import { listSsxRuleViolations, probeSsx, requestSsxToken } from "./ssx-client";
import { ssxEgressFetch } from "./ssx-egress-fetch";
import { normalizeSsxAlert } from "./ssx-alert";
import { ingest } from "./telemetry-store";
import { PostgresTelemetryStore } from "./telemetry-postgres";
import { telemetryDirectoryPort } from "./telemetry-directory";

type Running = { controller: AbortController; task: Promise<void> };
@Injectable()
export class SsxIntegrationService implements OnModuleInit, OnModuleDestroy {
  private readonly consumers = new Map<string, Running>();
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    private readonly credentials: SsxCredentialsService,
  ) {}

  async onModuleInit() {
    const rows = await this.db.$queryRaw<
      Array<{ tenant_id: string; integration_id: string; data: Record<string, unknown> }>
    >(
      Prisma.sql`SELECT i.tenant_id,i.id integration_id,i.data FROM trixus_telemetry.integrations i JOIN trixus_telemetry.integration_credentials c ON c.tenant_id=i.tenant_id AND c.integration_id=i.id WHERE i.data->>'provider'='ssx' AND i.data->>'active'='true'`,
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
    const credentials = validateSsxCredentials(raw);
    await this.integration(id, current.tenantId);
    const box = this.credentials.seal(credentials, current.tenantId, id);
    await this.db.$executeRaw(
      Prisma.sql`INSERT INTO trixus_telemetry.integration_credentials(tenant_id,integration_id,version,iv,auth_tag,ciphertext,updated_at) VALUES(${current.tenantId},${id},${box.version},${box.iv},${box.tag},${box.ciphertext},now()) ON CONFLICT(tenant_id,integration_id) DO UPDATE SET version=EXCLUDED.version,iv=EXCLUDED.iv,auth_tag=EXCLUDED.auth_tag,ciphertext=EXCLUDED.ciphertext,updated_at=now()`,
    );
    this.clearRuntimeToken(current.tenantId, id);
    await this.updateData(current.tenantId, id, { connectionStatus: "not_tested", active: false });
    this.stopConsumer(current.tenantId, id);
    return { id, credentialConfigured: true };
  }

  async removeCredentials(id: string, current: AuthenticatedUser) {
    this.assertConfigure(current);
    await this.integrationData(id, current.tenantId);
    await this.stopConsumer(current.tenantId, id);
    await this.db.$executeRaw(
      Prisma.sql`DELETE FROM trixus_telemetry.integration_credentials WHERE tenant_id=${current.tenantId} AND integration_id=${id}`,
    );
    await this.updateData(current.tenantId, id, { connectionStatus: "not_tested", active: false });
    this.clearRuntimeToken(current.tenantId, id);
    return { id, credentialConfigured: false };
  }

  async testConnection(id: string, supplied: unknown, current: AuthenticatedUser) {
    this.assertConfigure(current);
    await this.integration(id, current.tenantId);
    const secret =
      supplied === undefined || supplied === null
        ? await this.readCredentials(id, current.tenantId)
        : validateSsxCredentials(supplied);
    try {
      const result = await probeSsx(secret, ssxEgressFetch);
      await this.setConnectionStatus(current.tenantId, id, "test_succeeded");
      return { ...result, checkedAt: new Date().toISOString() };
    } catch (error) {
      await this.setConnectionStatus(current.tenantId, id, "error");
      throw error;
    }
  }

  async startReceiving(id: string, current: AuthenticatedUser) {
    this.assertConfigure(current);
    const data = await this.integrationData(id, current.tenantId);
    await this.readCredentials(id, current.tenantId);
    const active = { ...data, active: true };
    await this.updateData(current.tenantId, id, { active: true, connectionStatus: "reconnecting" });
    this.startConsumer(current.tenantId, id, active);
    return { id, active: true, connectionStatus: "reconnecting" as const };
  }

  async stopReceiving(id: string, current: AuthenticatedUser) {
    this.assertConfigure(current);
    await this.integrationData(id, current.tenantId);
    await this.stopConsumer(current.tenantId, id);
    await this.updateData(current.tenantId, id, { active: false, connectionStatus: "stopped" });
    return { id, active: false, connectionStatus: "stopped" as const };
  }

  private startConsumer(tenantId: string, id: string, data: Record<string, unknown>) {
    const key = this.consumerKey(tenantId, id);
    if (this.consumers.has(key)) return;
    const controller = new AbortController();
    const task = this.consume(tenantId, id, data, controller.signal).finally(() => {
      if (this.consumers.get(key)?.controller === controller) this.consumers.delete(key);
    });
    this.consumers.set(key, { controller, task });
  }

  private async consume(
    tenantId: string,
    id: string,
    data: Record<string, unknown>,
    signal: AbortSignal,
  ) {
    const intervalMinutes = Math.max(1, Math.min(10080, Number(data.intervalMinutes) || 1));
    const intervalMs = intervalMinutes * 60_000;
    const overlapMs = Math.max(5 * 60_000, intervalMs);
    let cursor =
      typeof data.ssxCursorAt === "string" && Number.isFinite(Date.parse(data.ssxCursorAt))
        ? data.ssxCursorAt
        : new Date(Date.now() - intervalMs).toISOString();
    let delayMs = 1000;
    while (!signal.aborted) {
      try {
        const secret = await this.readCredentials(id, tenantId);
        const token = await this.runtimeToken(tenantId, id, secret);
        const from = new Date(Math.max(0, Date.parse(cursor) - overlapMs)).toISOString();
        const rows = await listSsxRuleViolations(token, from, ssxEgressFetch);
        for (const row of rows) {
          if (signal.aborted) break;
          await this.receiveEvent(tenantId, id, row);
        }
        if (signal.aborted) break;
        const now = new Date().toISOString();
        cursor = now;
        await this.updateData(tenantId, id, {
          connectionStatus: "streaming",
          ssxCursorAt: cursor,
          lastSyncAt: now,
          lastTestAt: undefined,
        });
        delayMs = intervalMs;
      } catch (error) {
        if (signal.aborted) break;
        if (error instanceof UnauthorizedException || error instanceof BadRequestException) {
          await this.updateData(tenantId, id, { active: false, connectionStatus: "error" }).catch(
            () => undefined,
          );
          return;
        }
        await this.updateData(tenantId, id, { connectionStatus: "reconnecting" }).catch(
          () => undefined,
        );
      }
      await wait(delayMs, signal);
      delayMs = Math.min(Math.max(intervalMs, delayMs * 2), 30_000);
    }
  }

  private async receiveEvent(tenantId: string, integrationId: string, raw: unknown) {
    try {
      const event = normalizeSsxAlert(raw, { tenantId, integrationId }, new Date().toISOString());
      await ingest(new PostgresTelemetryStore(this.db, telemetryDirectoryPort), event);
    } catch (error) {
      if (!(error instanceof TelemetryDomainError)) throw error;
      const code =
        error instanceof Error && /^[A-Z0-9_]{1,80}$/.test(error.message)
          ? error.message
          : "EVENT_REJECTED";
      const row =
        raw && typeof raw === "object" && !Array.isArray(raw)
          ? (raw as Record<string, unknown>)
          : {};
      const externalId =
        typeof row.IdRuleViolation === "string" || typeof row.IdRuleViolation === "number"
          ? String(row.IdRuleViolation).slice(0, 191)
          : `invalid-${Buffer.from((JSON.stringify(raw) ?? String(raw)).slice(0, 500))
              .toString("base64url")
              .slice(0, 40)}`;
      await this.quarantine(tenantId, integrationId, externalId, code);
    }
  }

  private async quarantine(
    tenantId: string,
    integrationId: string,
    externalId: string,
    reason: string,
  ) {
    const key = createHashSafe(JSON.stringify([tenantId, integrationId, "ssx", externalId]));
    const event = {
      tenantId,
      integrationId,
      provider: "ssx",
      externalId,
      receivedAt: new Date().toISOString(),
    };
    await this.db.$executeRaw(
      Prisma.sql`INSERT INTO trixus_telemetry.events AS existing(tenant_id,event_key,integration_id,event_data,quarantine_reason) VALUES(${tenantId},${key},${integrationId},${JSON.stringify(event)}::jsonb,${reason}) ON CONFLICT(tenant_id,event_key) DO UPDATE SET quarantine_reason=coalesce(existing.quarantine_reason,EXCLUDED.quarantine_reason)`,
    );
  }

  private async runtimeToken(tenantId: string, id: string, credentials: SsxCredentials) {
    const key = this.consumerKey(tenantId, id);
    const existing = this.tokens.get(key);
    if (existing && existing.expiresAt > Date.now() + 30_000) return existing.value;
    const issued = await requestSsxToken(credentials, ssxEgressFetch);
    const token = { value: issued.accessToken, expiresAt: Date.now() + issued.expiresIn * 1000 };
    this.tokens.set(key, token);
    return token.value;
  }
  private readonly tokens = new Map<string, { value: string; expiresAt: number }>();
  private clearRuntimeToken(tenantId: string, id: string) {
    this.tokens.delete(this.consumerKey(tenantId, id));
  }

  private async readCredentials(id: string, tenantId: string) {
    const rows = await this.db.$queryRaw<
      Array<{ version: number; iv: string; auth_tag: string; ciphertext: string }>
    >(
      Prisma.sql`SELECT version,iv,auth_tag,ciphertext FROM trixus_telemetry.integration_credentials WHERE tenant_id=${tenantId} AND integration_id=${id}`,
    );
    if (!rows[0]) throw new BadRequestException({ code: "SSX_CREDENTIALS_NOT_CONFIGURED" });
    const row = rows[0];
    return this.credentials.open(
      { version: row.version as 1, iv: row.iv, tag: row.auth_tag, ciphertext: row.ciphertext },
      tenantId,
      id,
    );
  }
  private async integrationData(id: string, tenantId: string) {
    const rows = await this.db.$queryRaw<Array<{ data: Record<string, unknown> }>>(
      Prisma.sql`SELECT data FROM trixus_telemetry.integrations WHERE tenant_id=${tenantId} AND data->>'id'=${id}`,
    );
    if (!rows[0]) throw new NotFoundException("Integração não encontrada.");
    if (rows[0].data.provider !== "ssx")
      throw new BadRequestException("Esta operação é exclusiva da integração SSX.");
    return rows[0].data;
  }
  private async integration(id: string, tenantId: string) {
    await this.integrationData(id, tenantId);
  }
  private async updateData(tenantId: string, id: string, updates: Record<string, unknown>) {
    const safeUpdates = Object.fromEntries(
      Object.entries(updates).filter(([, value]) => value !== undefined),
    );
    await this.db.$executeRaw(
      Prisma.sql`UPDATE trixus_telemetry.integrations SET data=data || ${JSON.stringify(safeUpdates)}::jsonb WHERE tenant_id=${tenantId} AND data->>'id'=${id}`,
    );
  }
  private async setConnectionStatus(
    tenantId: string,
    id: string,
    status: "test_succeeded" | "error",
  ) {
    await this.updateData(tenantId, id, {
      connectionStatus: status,
      lastTestAt: new Date().toISOString(),
    });
  }
  private async stopConsumer(tenantId: string, id: string) {
    const key = this.consumerKey(tenantId, id),
      running = this.consumers.get(key);
    running?.controller.abort();
    await running?.task;
    this.consumers.delete(key);
    this.clearRuntimeToken(tenantId, id);
  }
  private consumerKey(tenantId: string, id: string) {
    return `${tenantId}:${id}`;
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
}

function createHashSafe(value: string) {
  return createHash("sha256").update(value).digest("hex");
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
