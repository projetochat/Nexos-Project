import { PlanEntitlementService } from "../../platform/plan-entitlement.service";
import { assertProductConnectionUse } from "../../platform/product-connection-license.service";
import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { PrismaService } from "../../prisma/prisma.service";
import { MetaCredentialsService } from "./meta-credentials.service";
import { MetaCloudClient } from "./meta-cloud.protocol";
import type { MetaAppRow, MetaAppSecret, MetaBindingRow } from "./meta-app-store.service";
@Injectable()
export class MetaRuntime {
  constructor(
    @Inject(PrismaService) readonly db: PrismaService,
    @Inject(MetaCredentialsService) readonly crypto: MetaCredentialsService,
  ) {}
  async admit(tenantId: string, connectionId: string) {
    const entitlements = new PlanEntitlementService(this.db);
    await entitlements.assertTenantOperational(tenantId);
    await entitlements.assertFeature(tenantId, "chat");
    await assertProductConnectionUse(this.db, tenantId, connectionId, "chat");
  }
  async load(tenantId: string, connectionId: string) {
    await this.admit(tenantId, connectionId);
    const rows = await this.db.$queryRaw<
      Array<
        MetaBindingRow & {
          app_id: string;
          graph_version: string;
          app_secret_box: MetaAppRow["secret_box"];
        }
      >
    >(
      Prisma.sql`SELECT b.tenant_id,b.connection_id,b.app_key,b.waba_id,b.phone_id,b.revision,b.verified_at,b.token_box,a.app_id,a.graph_version,a.secret_box AS app_secret_box FROM trixus_meta_cloud.bindings b JOIN trixus_meta_cloud.apps a ON a.tenant_id=b.tenant_id AND a.id=b.app_key JOIN messaging_connections c ON c."tenantId"=b.tenant_id AND c.id=b.connection_id WHERE b.tenant_id=${tenantId} AND b.connection_id=${connectionId} AND b.verified_at IS NOT NULL AND c."providerType"='META_CLOUD'AND c."archivedAt"IS NULL AND c."serviceEnabled"=true AND c.status='CONNECTED'`,
    );
    const row = rows[0];
    if (!row?.token_box) throw new BadRequestException("A conexão Meta precisa ser verificada.");
    const secret = this.crypto.open<MetaAppSecret>(row.app_secret_box, tenantId, row.app_key),
      token = this.crypto.open<{ accessToken: string }>(row.token_box, tenantId, connectionId);
    return {
      binding: row,
      client: new MetaCloudClient({
        appId: row.app_id,
        appSecret: secret.appSecret,
        accessToken: token.accessToken,
        phoneNumberId: row.phone_id,
        wabaId: row.waba_id,
        graphVersion: row.graph_version,
        verifyToken: secret.verifyToken,
      }),
    };
  }
}
