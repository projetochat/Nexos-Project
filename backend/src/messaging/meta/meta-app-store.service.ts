import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { randomUUID, randomBytes } from "node:crypto";
import { Prisma, MessagingProviderType } from "../../generated/prisma";
import { PrismaService } from "../../prisma/prisma.service";
import { PlanEntitlementService } from "../../platform/plan-entitlement.service";
import type { AuthenticatedUser } from "../../auth/auth.types";
import { roleConnectionIds, connectionIdAccess } from "../../auth/connection-access";
import { MetaCredentialsService, type MetaSecretBox } from "./meta-credentials.service";
export type MetaAppRow = {
  tenant_id: string;
  id: string;
  app_id: string;
  graph_version: string;
  login_config_id: string | null;
  secret_box: MetaSecretBox;
  revision: number;
};
export type MetaAppSecret = { appSecret: string; verifyToken: string };
export type MetaBindingRow = {
  tenant_id: string;
  connection_id: string;
  app_key: string;
  waba_id: string;
  phone_id: string;
  revision: number;
  verified_at: Date | null;
  token_box: MetaSecretBox | null;
};
function numeric(value: unknown) {
  if (typeof value !== "string" || !/^\d{5,30}$/.test(value))
    throw new BadRequestException("Informe um identificador Meta válido.");
  return value;
}
@Injectable()
export class MetaAppStore {
  constructor(
    @Inject(PrismaService) readonly db: PrismaService,
    @Inject(MetaCredentialsService) readonly crypto: MetaCredentialsService,
    @Inject(PlanEntitlementService) private readonly entitlements: PlanEntitlementService,
  ) {}
  async context(c: AuthenticatedUser) {
    if (
      !c.tenantId ||
      c.portalAccessId ||
      c.impersonationSessionId ||
      (c.surface && c.surface !== "tenant")
    )
      throw new ForbiddenException("Esta sessão não pode configurar a API Oficial.");
    await this.entitlements.assertFeature(c.tenantId, "chat");
  }
  async actor(
    tx: Prisma.TransactionClient,
    c: AuthenticatedUser,
    permission: "connections.create" | "connections.update" | "messages.send",
  ) {
    if (!c.sid) throw new ForbiddenException("Entre novamente para configurar a API Oficial.");
    const rows = await tx.$queryRaw<Array<{ id: string; key: string; metadata: unknown }>>(
      Prisma.sql`SELECT m.id,r.key,r.metadata FROM tenant_memberships m JOIN users u ON u.id=m."userId" JOIN roles r ON r.id=m."roleId"AND r."tenantId"=m."tenantId" JOIN auth_sessions s ON s.id=${c.sid} AND s."userId"=u.id AND s."tenantId"=m."tenantId" AND s."membershipId"=m.id WHERE m."tenantId"=${c.tenantId} AND m.id=${c.membershipId} AND m."userId"=${c.userId} AND m.status='ACTIVE'AND u.status='ACTIVE'AND r.active=true AND s."revokedAt"IS NULL AND s."expiresAt">CURRENT_TIMESTAMP AND s."portalAccessId"IS NULL AND s."impersonationSessionId"IS NULL AND s."parentSessionId"IS NOT DISTINCT FROM ${c.parentSessionId ?? null} AND(r.key='tenant_admin'OR EXISTS(SELECT 1 FROM role_permissions rp WHERE rp."roleId"=r.id AND rp."permissionId"=${permission})) FOR SHARE OF m,u,r`,
    );
    if (!rows.length) throw new ForbiddenException();
    if (c.parentSessionId) {
      const parent = await tx.$queryRaw<Array<{ id: string }>>(
        Prisma.sql`SELECT s.id FROM auth_sessions s JOIN users u ON u.id=s."userId" WHERE s.id=${c.parentSessionId} AND s."userId"=${c.userId} AND s."tenantId"IS NULL AND s."membershipId"IS NULL AND s."portalAccessId"IS NULL AND s."impersonationSessionId"IS NULL AND s."parentSessionId"IS NULL AND s."revokedAt"IS NULL AND s."expiresAt">CURRENT_TIMESTAMP AND u.status='ACTIVE'AND u."platformRole"<>'USER'`,
      );
      if (!parent.length) throw new ForbiddenException();
    }
    return { ...c, roleKey: rows[0].key, connectionIds: roleConnectionIds(rows[0]) };
  }
  async appScope(tx: Prisma.TransactionClient, c: AuthenticatedUser, key: string) {
    const rows = await tx.$queryRaw<Array<{ connection_id: string }>>(
      Prisma.sql`SELECT connection_id FROM trixus_meta_cloud.bindings WHERE tenant_id=${c.tenantId} AND app_key=${key}`,
    );
    if (!rows.length) return;
    const count = await tx.messagingConnection.count({
      where: {
        AND: [
          { tenantId: c.tenantId, id: { in: rows.map((r) => r.connection_id) } },
          connectionIdAccess(c),
        ],
      },
    });
    if (count !== rows.length)
      throw new ForbiddenException("O aplicativo também atende instâncias fora do seu acesso.");
  }
  async app(
    tenantId: string,
    key: string,
    db: Pick<Prisma.TransactionClient, "$queryRaw"> = this.db,
  ) {
    const [row] = await db.$queryRaw<MetaAppRow[]>(
      Prisma.sql`SELECT tenant_id,id,app_id,graph_version,login_config_id,secret_box,revision FROM trixus_meta_cloud.apps WHERE tenant_id=${tenantId} AND id=${key}`,
    );
    if (!row) throw new NotFoundException("Aplicativo Meta não encontrado.");
    return row;
  }
  metadata(app: MetaAppRow) {
    return {
      id: app.id,
      appId: app.app_id,
      graphVersion: app.graph_version,
      loginConfigId: app.login_config_id,
      revision: app.revision,
    };
  }
  async list(c: AuthenticatedUser) {
    await this.context(c);
    const rows = await this.db.$queryRaw<MetaAppRow[]>(
      Prisma.sql`SELECT tenant_id,id,app_id,graph_version,login_config_id,secret_box,revision FROM trixus_meta_cloud.apps WHERE tenant_id=${c.tenantId} ORDER BY updated_at DESC`,
    );
    const bindings = await this.db.$queryRaw<Array<{ app_key: string; connection_id: string }>>(
      Prisma.sql`SELECT app_key,connection_id FROM trixus_meta_cloud.bindings WHERE tenant_id=${c.tenantId}`,
    );
    const allowed = new Set(c.connectionIds ?? []);
    const visible = rows.filter(
      (app) =>
        c.roleKey === "tenant_admin" ||
        !bindings.some((b) => b.app_key === app.id) ||
        bindings.some((b) => b.app_key === app.id && allowed.has(b.connection_id)),
    );
    return {
      encryptionReady: this.crypto.ready(),
      apps: visible.map((row) => ({
        ...this.metadata(row),
        canManage:
          Boolean(c.permissions?.includes("connections.update")) &&
          (c.roleKey === "tenant_admin" ||
            bindings
              .filter((b) => b.app_key === row.id)
              .every((b) => allowed.has(b.connection_id))),
      })),
    };
  }
  async saveApp(
    c: AuthenticatedUser,
    input: {
      id?: string;
      appId: string;
      graphVersion: string;
      loginConfigId?: string | null;
      appSecret?: string;
      revision: number;
    },
  ) {
    await this.context(c);
    if (!input || typeof input !== "object")
      throw new BadRequestException("Revise o aplicativo Meta.");
    numeric(input.appId);
    if (
      !/^v\d{2}\.0$/.test(input.graphVersion) ||
      !Number.isInteger(input.revision) ||
      input.revision < 0 ||
      input.revision > 2147483645
    )
      throw new BadRequestException("Revise a versão da API e do cadastro.");
    if (input.loginConfigId) numeric(input.loginConfigId);
    const key = input.id ?? randomUUID();
    return this.db.$transaction(async (tx) => {
      c = await this.actor(tx, c, "connections.update");
      await tx.$queryRaw(
        Prisma.sql`SELECT true AS locked FROM pg_advisory_xact_lock(hashtextextended(${c.tenantId},607142))`,
      );
      if (input.id) await this.appScope(tx, c, key);
      let before: MetaAppRow | undefined;
      if (input.id) before = await this.app(c.tenantId, key, tx);
      if ((before?.revision ?? 0) !== input.revision)
        throw new ConflictException("O aplicativo foi alterado. Atualize a configuração.");
      if (before && before.app_id !== input.appId)
        throw new BadRequestException("Cadastre outro aplicativo para alterar o App ID.");
      const previousSecret: MetaAppSecret | undefined = before
        ? this.crypto.open(before.secret_box, c.tenantId, key)
        : undefined;
      const secret: MetaAppSecret = before
        ? this.crypto.open(before.secret_box, c.tenantId, key)
        : { appSecret: "", verifyToken: randomBytes(24).toString("hex") };
      if (input.appSecret !== undefined) {
        if (
          typeof input.appSecret !== "string" ||
          !input.appSecret.trim() ||
          input.appSecret.length > 500
        )
          throw new BadRequestException("Informe o App Secret.");
        secret.appSecret = input.appSecret.trim();
      }
      if (!secret.appSecret) throw new BadRequestException("Informe o App Secret.");
      const box = this.crypto.seal(secret, c.tenantId, key),
        revision = input.revision + 1;
      await tx.$executeRaw(
        Prisma.sql`INSERT INTO trixus_meta_cloud.apps(tenant_id,id,app_id,graph_version,login_config_id,secret_box,revision)VALUES(${c.tenantId},${key},${input.appId},${input.graphVersion},${input.loginConfigId || null},${JSON.stringify(box)}::jsonb,${revision})ON CONFLICT(tenant_id,id)DO UPDATE SET graph_version=EXCLUDED.graph_version,login_config_id=EXCLUDED.login_config_id,secret_box=EXCLUDED.secret_box,revision=EXCLUDED.revision,updated_at=CURRENT_TIMESTAMP`,
      );
      if (
        before &&
        (JSON.stringify(previousSecret) !== JSON.stringify(secret) ||
          before.graph_version !== input.graphVersion)
      ) {
        await tx.$executeRaw(
          Prisma.sql`UPDATE trixus_meta_cloud.bindings SET verified_at=NULL,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${c.tenantId} AND app_key=${key}`,
        );
        const bindings = await tx.$queryRaw<Array<{ connection_id: string }>>(
          Prisma.sql`SELECT connection_id FROM trixus_meta_cloud.bindings WHERE tenant_id=${c.tenantId} AND app_key=${key}`,
        );
        if (bindings.length)
          await tx.messagingConnection.updateMany({
            where: { tenantId: c.tenantId, id: { in: bindings.map((b) => b.connection_id) } },
            data: { status: "DISCONNECTED", serviceEnabled: false },
          });
      }
      await this.audit(tx, c.tenantId, c.membershipId, "app.saved", key, null, revision);
      return this.metadata({
        tenant_id: c.tenantId,
        id: key,
        app_id: input.appId,
        graph_version: input.graphVersion,
        login_config_id: input.loginConfigId || null,
        secret_box: box,
        revision,
      });
    });
  }
  async binding(c: AuthenticatedUser, id: string) {
    const conn = await this.db.messagingConnection.findFirst({
      where: {
        AND: [
          {
            tenantId: c.tenantId,
            id,
            providerType: MessagingProviderType.META_CLOUD,
            archivedAt: null,
          },
          connectionIdAccess(c),
        ],
      },
    });
    if (!conn) throw new NotFoundException("Instância Meta não encontrada.");
    const [binding] = await this.db.$queryRaw<MetaBindingRow[]>(
      Prisma.sql`SELECT tenant_id,connection_id,app_key,waba_id,phone_id,revision,verified_at,token_box FROM trixus_meta_cloud.bindings WHERE tenant_id=${c.tenantId} AND connection_id=${id}`,
    );
    if (!binding) throw new NotFoundException("Configuração Meta não encontrada.");
    return { connection: conn, binding, app: await this.app(c.tenantId, binding.app_key) };
  }
  async createConnection(
    c: AuthenticatedUser,
    input: {
      name: string;
      color?: string;
      appKey: string;
      wabaId: string;
      phoneNumberId: string;
      accessToken?: string;
    },
  ) {
    await this.context(c);
    if (!input || typeof input !== "object")
      throw new BadRequestException("Revise a instância Meta.");
    numeric(input.wabaId);
    numeric(input.phoneNumberId);
    if (
      typeof input.name !== "string" ||
      input.name.trim().length < 2 ||
      input.name.trim().length > 100 ||
      (input.color && !/^#[a-f0-9]{6}$/i.test(input.color)) ||
      (input.accessToken !== undefined &&
        (typeof input.accessToken !== "string" ||
          !input.accessToken.trim() ||
          input.accessToken.length > 20000))
    )
      throw new BadRequestException("Revise nome e cor.");
    await this.entitlements.assertTenantOperational(c.tenantId);
    const usage = await this.entitlements.getUsage(c.tenantId);
    await this.entitlements.assertWithinLimit(c.tenantId, "maxConnections", usage.connections);
    return this.db.$transaction(async (tx) => {
      c = await this.actor(tx, c, "connections.create");
      await tx.$queryRaw(
        Prisma.sql`SELECT true AS locked FROM pg_advisory_xact_lock(hashtextextended(${c.tenantId},607142))`,
      );
      await this.app(c.tenantId, input.appKey, tx);
      await tx.$queryRaw(
        Prisma.sql`SELECT "tenantId"FROM tenant_onboarding_states WHERE "tenantId"=${c.tenantId} FOR UPDATE`,
      );
      const count = await tx.messagingConnection.count({
        where: { tenantId: c.tenantId, archivedAt: null, status: { not: "REMOVED" } },
      });
      await this.entitlements.assertWithinLimit(c.tenantId, "maxConnections", count);
      const duplicate = await tx.messagingConnection.findFirst({
        where: {
          tenantId: c.tenantId,
          archivedAt: null,
          OR: [
            { name: { equals: input.name.trim(), mode: "insensitive" } },
            { providerType: "META_CLOUD", externalReference: input.phoneNumberId },
          ],
        },
        select: { id: true },
      });
      if (duplicate)
        throw new ConflictException("Já existe uma instância com este nome ou número.");
      const conn = await tx.messagingConnection.create({
        data: {
          tenantId: c.tenantId,
          name: input.name.trim(),
          color: input.color ?? "#22c55e",
          providerType: "META_CLOUD",
          status: "DISCONNECTED",
          serviceEnabled: false,
          externalReference: input.phoneNumberId,
        },
      });
      await tx.$executeRaw(
        Prisma.sql`INSERT INTO trixus_meta_cloud.bindings(tenant_id,connection_id,app_key,waba_id,phone_id,token_box)VALUES(${c.tenantId},${conn.id},${input.appKey},${input.wabaId},${input.phoneNumberId},${input.accessToken ? JSON.stringify(this.crypto.seal({ accessToken: input.accessToken.trim() }, c.tenantId, conn.id)) : null}::jsonb)`,
      );
      await this.audit(
        tx,
        c.tenantId,
        c.membershipId,
        "connection.created",
        input.appKey,
        conn.id,
        1,
      );
      return { id: conn.id };
    });
  }
  async audit(
    tx: Pick<Prisma.TransactionClient, "$executeRaw">,
    tenantId: string,
    actor: string | null,
    action: string,
    appKey: string | null,
    connectionId: string | null,
    revision: number | null,
  ) {
    await tx.$executeRaw(
      Prisma.sql`INSERT INTO trixus_meta_cloud.audit(tenant_id,id,actor_membership_id,app_key,connection_id,action,revision)VALUES(${tenantId},${randomUUID()},${actor},${appKey},${connectionId},${action},${revision})`,
    );
  }
  async appForWebhook(key: string) {
    const [app] = await this.db.$queryRaw<MetaAppRow[]>(
      Prisma.sql`SELECT tenant_id,id,app_id,graph_version,login_config_id,secret_box,revision FROM trixus_meta_cloud.apps WHERE id=${key}`,
    );
    if (!app) throw new NotFoundException("Aplicativo Meta não encontrado.");
    return app;
  }
  async webhookBindings(app: MetaAppRow) {
    return this.db.$queryRaw<MetaBindingRow[]>(
      Prisma.sql`SELECT b.tenant_id,b.connection_id,b.app_key,b.waba_id,b.phone_id,b.revision,b.verified_at,b.token_box FROM trixus_meta_cloud.bindings b JOIN messaging_connections c ON c."tenantId"=b.tenant_id AND c.id=b.connection_id WHERE b.tenant_id=${app.tenant_id} AND b.app_key=${app.id} AND b.verified_at IS NOT NULL AND c."archivedAt"IS NULL AND c."serviceEnabled"=true AND c.status='CONNECTED'AND c."providerType"='META_CLOUD'`,
    );
  }
  async revealVerifyToken(c: AuthenticatedUser, key: string) {
    await this.context(c);
    return this.db.$transaction(async (tx) => {
      c = await this.actor(tx, c, "connections.update");
      await this.appScope(tx, c, key);
      const app = await this.app(c.tenantId, key, tx);
      const secret = this.crypto.open<MetaAppSecret>(app.secret_box, c.tenantId, key);
      await this.audit(
        tx,
        c.tenantId,
        c.membershipId,
        "verification_token.revealed",
        key,
        null,
        app.revision,
      );
      return { verifyToken: secret.verifyToken };
    });
  }
}
