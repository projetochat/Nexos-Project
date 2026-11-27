import { Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import Redis from "ioredis";
/** Reads the existing expiring Realtime presence keys; failure never drops an inbound message. */
@Injectable()
export class ConversationRoutingPresence {
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}
  async onlineMembers(tenantId: string, membershipIds: string[]): Promise<Set<string>> {
    const ids = [...new Set(membershipIds)];
    if (!ids.length) return new Set();
    const url = this.config.get<string>("REDIS_URL");
    if (!url) return new Set();
    const redis = new Redis(url, {
      lazyConnect: true,
      maxRetriesPerRequest: 0,
      connectTimeout: 1500,
      commandTimeout: 1500,
      enableOfflineQueue: false,
      retryStrategy: () => null,
    });
    redis.on("error", () => undefined);
    try {
      await redis.connect();
      const values = await redis.mget(...ids.map((id) => `trixus:presence:${tenantId}:${id}`));
      return new Set(
        ids.filter((_id, index) => {
          try {
            return JSON.parse(values[index] ?? "null")?.status === "online";
          } catch {
            return false;
          }
        }),
      );
    } catch {
      return new Set();
    } finally {
      redis.disconnect();
    }
  }
}
