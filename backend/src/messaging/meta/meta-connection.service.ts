import { BadRequestException, ConflictException, Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Prisma } from "../../generated/prisma";
import type { AuthenticatedUser } from "../../auth/auth.types";
import { connectionIdAccess } from "../../auth/connection-access";
import {
  MetaAppStore,
  type MetaAppSecret,
  type MetaBindingRow,
  type MetaAppRow,
} from "./meta-app-store.service";
import { MetaCloudClient, type MetaCloudCredentials } from "./meta-cloud.protocol";
import { metaState, metaStateHash, metaAuthorizationUrl, metaPublicBase } from "./meta-cloud.oauth";
import { exchangeMetaCode } from "./meta-oauth-exchange";

@Injectable()
export class MetaConnectionService {
  constructor(
    @Inject(MetaAppStore) readonly store: MetaAppStore,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}
  credentials(app: MetaAppRow, binding: MetaBindingRow, token?: string): MetaCloudCredentials {
    const secret = this.store.crypto.open<MetaAppSecret>(app.secret_box, app.tenant_id, app.id);
    const accessToken =
      token ??
      (binding.token_box
        ? this.store.crypto.open<{ accessToken: string }>(
            binding.token_box,
            app.tenant_id,
            binding.connection_id,
          ).accessToken
        : "");
    if (!accessToken)
      throw new BadRequestException("Informe o token ou autorize o aplicativo pela Meta.");
    return {
      appId: app.app_id,
      appSecret: secret.appSecret,
      verifyToken: secret.verifyToken,
      graphVersion: app.graph_version,
      wabaId: binding.waba_id,
      phoneNumberId: binding.phone_id,
      accessToken,
    };
  }
  async detail(c: AuthenticatedUser, id: string) {
    await this.store.context(c);
    const x = await this.store.binding(c, id);
    let base: string | null = null;
    try {
      base = metaPublicBase(this.config.get<string>("META_PUBLIC_BASE_URL"));
    } catch {
      // Configuration details remain available before the public webhook origin is configured.
    }
    return {
      connectionId: id,
      app: this.store.metadata(x.app),
      wabaId: x.binding.waba_id,
      phoneNumberId: x.binding.phone_id,
      revision: x.binding.revision,
      verifiedAt: x.binding.verified_at,
      hasToken: Boolean(x.binding.token_box),
      serviceEnabled: x.connection.serviceEnabled,
      webhookUrl: base ? `${base}/api/webhooks/meta/${x.app.id}` : null,
      loginReady: Boolean(base && x.app.login_config_id),
      encryptionReady: this.store.crypto.ready(),
    };
  }
  async saveToken(c: AuthenticatedUser, id: string, accessToken: string, revision: number) {
    await this.store.context(c);
    if (
      typeof accessToken !== "string" ||
      !accessToken.trim() ||
      accessToken.length > 20000 ||
      !Number.isInteger(revision)
    )
      throw new BadRequestException("Informe o token Meta.");
    const snapshot = await this.store.binding(c, id);
    return this.store.db.$transaction(async (tx) => {
      c = await this.store.actor(tx, c, "connections.update");
      const scoped = await tx.messagingConnection.findFirst({
        where: {
          AND: [
            { id, tenantId: c.tenantId, providerType: "META_CLOUD", archivedAt: null },
            connectionIdAccess(c),
          ],
        },
      });
      if (!scoped) throw new BadRequestException("Instância indisponível.");
      const n = await tx.$executeRaw(
        Prisma.sql`UPDATE trixus_meta_cloud.bindings SET token_box=${JSON.stringify(this.store.crypto.seal({ accessToken: accessToken.trim() }, c.tenantId, id))}::jsonb,verified_at=NULL,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${c.tenantId} AND connection_id=${id} AND revision=${revision} AND app_key=${snapshot.app.id}`,
      );
      if (n !== 1) throw new ConflictException("A configuração mudou. Atualize a instância.");
      await tx.messagingConnection.update({
        where: { id, tenantId: c.tenantId },
        data: { status: "DISCONNECTED", serviceEnabled: false },
      });
      await this.store.audit(
        tx,
        c.tenantId,
        c.membershipId,
        "token.saved",
        snapshot.app.id,
        id,
        revision + 1,
      );
      return { saved: true, revision: revision + 1 };
    });
  }
  async verify(c: AuthenticatedUser, id: string) {
    await this.store.context(c);
    c = await this.store.db.$transaction((tx) => this.store.actor(tx, c, "connections.update"));
    const snapshot = await this.store.binding(c, id);
    const credentials = this.credentials(snapshot.app, snapshot.binding),
      client = new MetaCloudClient(credentials);
    const asset = await client.verifyAssets();
    c = await this.authorizeBeforeSubscribe(c, id, snapshot.app, snapshot.binding);
    await client.subscribe();
    return this.commit(
      c,
      id,
      snapshot.app,
      snapshot.binding,
      credentials.accessToken,
      asset,
      undefined,
      snapshot.connection.updatedAt,
    );
  }
  private async commit(
    c: AuthenticatedUser,
    id: string,
    app: MetaAppRow,
    binding: MetaBindingRow,
    token: string,
    asset: { phone: string },
    stateHash?: string,
    connectionUpdatedAt?: Date,
  ) {
    return this.store.db.$transaction(async (tx) => {
      c = await this.store.actor(tx, c, "connections.update");
      const live = await this.store.app(c.tenantId, app.id, tx);
      if (live.revision !== app.revision)
        throw new ConflictException("O aplicativo mudou durante a verificação. Tente novamente.");
      const conn = await tx.messagingConnection.findFirst({
        where: {
          AND: [
            { id, tenantId: c.tenantId, archivedAt: null, providerType: "META_CLOUD" },
            connectionIdAccess(c),
          ],
        },
      });
      if (
        !conn ||
        (connectionUpdatedAt && conn.updatedAt.getTime() !== connectionUpdatedAt.getTime())
      )
        throw new ConflictException(
          "A instância foi alterada. Verifique a configuração novamente.",
        );
      if (conn.ownerPhoneNormalized && conn.ownerPhoneNormalized !== asset.phone)
        throw new BadRequestException(
          "O número da instância mudou. Cadastre uma nova instância e migre o histórico explicitamente.",
        );
      if (stateHash) {
        const state = await tx.$queryRaw<Array<{ state_hash: string }>>(
          Prisma.sql`SELECT state_hash FROM trixus_meta_cloud.oauth_states WHERE state_hash=${stateHash} AND tenant_id=${c.tenantId} AND connection_id=${id} AND actor_membership_id=${c.membershipId} AND consumed_at IS NOT NULL AND expires_at>CURRENT_TIMESTAMP FOR UPDATE`,
        );
        if (!state.length) throw new ConflictException("A autorização foi substituída ou expirou.");
      }
      const n = await tx.$executeRaw(
        Prisma.sql`UPDATE trixus_meta_cloud.bindings SET token_box=${JSON.stringify(this.store.crypto.seal({ accessToken: token }, c.tenantId, id))}::jsonb,verified_at=CURRENT_TIMESTAMP,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${c.tenantId} AND connection_id=${id} AND revision=${binding.revision}`,
      );
      if (n !== 1) throw new ConflictException("A instância mudou durante a verificação.");
      const activated = await tx.messagingConnection.updateMany({
        where: {
          id,
          tenantId: c.tenantId,
          updatedAt: conn.updatedAt,
          archivedAt: null,
          providerType: "META_CLOUD",
        },
        data: {
          status: "CONNECTED",
          serviceEnabled: true,
          ownerPhoneNormalized: asset.phone,
          ownerExternalId: asset.phone,
        },
      });
      if (activated.count !== 1)
        throw new ConflictException(
          "A instância foi alterada durante a verificação. A situação atual foi preservada.",
        );
      await this.store.audit(
        tx,
        c.tenantId,
        c.membershipId,
        "connection.verified",
        app.id,
        id,
        binding.revision + 1,
      );
      return { connected: true, revision: binding.revision + 1 };
    });
  }
  async startLogin(c: AuthenticatedUser, id: string) {
    await this.store.context(c);
    c = await this.store.db.$transaction((tx) => this.store.actor(tx, c, "connections.update"));
    const x = await this.store.binding(c, id),
      state = metaState(),
      publicBase = metaPublicBase(this.config.get<string>("META_PUBLIC_BASE_URL"));
    if (!x.app.login_config_id)
      throw new BadRequestException("Configure o Login for Business do aplicativo.");
    const url = metaAuthorizationUrl({
      appId: x.app.app_id,
      configId: x.app.login_config_id,
      graphVersion: x.app.graph_version,
      state: state.value,
      publicBase,
    });
    await this.store.db.$transaction(async (tx) => {
      c = await this.store.actor(tx, c, "connections.update");
      const scoped = await tx.messagingConnection.findFirst({
        where: {
          AND: [
            { id, tenantId: c.tenantId, providerType: "META_CLOUD", archivedAt: null },
            connectionIdAccess(c),
          ],
        },
        select: { id: true },
      });
      if (!scoped) throw new BadRequestException("Instância indisponível.");
      await tx.$executeRaw(
        Prisma.sql`INSERT INTO trixus_meta_cloud.oauth_states(state_hash,tenant_id,connection_id,app_key,app_revision,actor_membership_id,actor_context,expires_at)VALUES(${state.hash},${c.tenantId},${id},${x.app.id},${x.app.revision},${c.membershipId},${JSON.stringify(c)}::jsonb,CURRENT_TIMESTAMP+INTERVAL '10 minutes')ON CONFLICT(tenant_id,connection_id,actor_membership_id)DO UPDATE SET state_hash=EXCLUDED.state_hash,app_key=EXCLUDED.app_key,app_revision=EXCLUDED.app_revision,actor_context=EXCLUDED.actor_context,expires_at=EXCLUDED.expires_at,consumed_at=NULL`,
      );
      await this.store.audit(
        tx,
        c.tenantId,
        c.membershipId,
        "login.started",
        x.app.id,
        id,
        x.app.revision,
      );
    });
    return { url };
  }
  async finishLogin(state: string, code: string) {
    const hash = metaStateHash(state);
    if (typeof code !== "string" || !code || code.length > 4096)
      throw new BadRequestException("Código Meta inválido.");
    const row = await this.store.db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{
          tenant_id: string;
          connection_id: string;
          app_key: string;
          app_revision: number;
          actor_context: AuthenticatedUser;
        }>
      >(
        Prisma.sql`UPDATE trixus_meta_cloud.oauth_states SET consumed_at=CURRENT_TIMESTAMP WHERE state_hash=${hash} AND consumed_at IS NULL AND expires_at>CURRENT_TIMESTAMP RETURNING tenant_id,connection_id,app_key,app_revision,actor_context`,
      );
      if (!rows.length) throw new BadRequestException("Autorização Meta inválida ou expirada.");
      const actor = await this.store.actor(tx, rows[0].actor_context, "connections.update");
      return { ...rows[0], actor_context: actor };
    });
    let c: AuthenticatedUser = row.actor_context;
    await this.store.context(c);
    const snapshot = await this.store.binding(c, row.connection_id);
    if (snapshot.app.id !== row.app_key || snapshot.app.revision !== row.app_revision)
      throw new ConflictException("O aplicativo foi alterado. Autorize novamente.");
    const secret = this.store.crypto.open<MetaAppSecret>(
      snapshot.app.secret_box,
      c.tenantId,
      snapshot.app.id,
    );
    const accessToken = await exchangeMetaCode({
      appId: snapshot.app.app_id,
      appSecret: secret.appSecret,
      graphVersion: snapshot.app.graph_version,
      code,
      redirectUri:
        metaPublicBase(this.config.get<string>("META_PUBLIC_BASE_URL")) +
        "/api/messaging/meta/oauth/callback",
    });
    const client = new MetaCloudClient(
      this.credentials(snapshot.app, snapshot.binding, accessToken),
    );
    const asset = await client.verifyAssets();
    c = await this.authorizeBeforeSubscribe(
      c,
      row.connection_id,
      snapshot.app,
      snapshot.binding,
      hash,
    );
    await client.subscribe();
    await this.commit(
      c,
      row.connection_id,
      snapshot.app,
      snapshot.binding,
      accessToken,
      asset,
      hash,
      snapshot.connection.updatedAt,
    );
    return { connected: true };
  }
  private async authorizeBeforeSubscribe(
    c: AuthenticatedUser,
    id: string,
    app: MetaAppRow,
    binding: MetaBindingRow,
    stateHash?: string,
  ) {
    c = await this.store.db.$transaction((tx) => this.store.actor(tx, c, "connections.update"));
    const current = await this.store.binding(c, id);
    if (
      current.app.revision !== app.revision ||
      current.app.id !== app.id ||
      current.binding.revision !== binding.revision
    )
      throw new ConflictException("A configuração mudou durante a verificação.");
    if (stateHash) {
      const rows = await this.store.db.$queryRaw<Array<{ state_hash: string }>>(
        Prisma.sql`SELECT state_hash FROM trixus_meta_cloud.oauth_states WHERE state_hash=${stateHash} AND tenant_id=${c.tenantId} AND connection_id=${id} AND actor_membership_id=${c.membershipId} AND consumed_at IS NOT NULL AND expires_at>CURRENT_TIMESTAMP`,
      );
      if (!rows.length) throw new ConflictException("A autorização foi substituída ou expirou.");
    }
    return c;
  }

  async availability(c: AuthenticatedUser, id: string, enabled: boolean) {
    await this.store.context(c);
    if (typeof enabled !== "boolean")
      throw new BadRequestException("Informe a situação do atendimento.");
    return this.store.db.$transaction(async (tx) => {
      c = await this.store.actor(tx, c, "connections.update");
      const conn = await tx.messagingConnection.findFirst({
        where: {
          AND: [
            { tenantId: c.tenantId, id, archivedAt: null, providerType: "META_CLOUD" },
            connectionIdAccess(c),
          ],
        },
      });
      if (!conn) throw new BadRequestException("Instância indisponível.");
      if (enabled) {
        const rows = await tx.$queryRaw<Array<{ verified_at: Date | null }>>(
          Prisma.sql`SELECT verified_at FROM trixus_meta_cloud.bindings WHERE tenant_id=${c.tenantId} AND connection_id=${id} FOR SHARE`,
        );
        if (!rows[0]?.verified_at || conn.status !== "CONNECTED")
          throw new BadRequestException("Verifique a conexão antes de ativar o atendimento.");
      }
      await tx.messagingConnection.update({
        where: { id, tenantId: c.tenantId },
        data: { serviceEnabled: enabled },
      });
      await this.store.audit(
        tx,
        c.tenantId,
        c.membershipId,
        enabled ? "service.enabled" : "service.paused",
        null,
        id,
        null,
      );
      return { serviceEnabled: enabled };
    });
  }
}
