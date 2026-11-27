import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class AuthSessionCleanupService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AuthSessionCleanupService.name);
  private timer?: NodeJS.Timeout;
  private scheduled?: Promise<void>;
  private stopping = false;
  protected readonly keepAlive: boolean = false;
  protected readonly owner: "monolith" | "identity-worker" = "monolith";

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  onModuleInit() {
    const owner = process.env.TRIXUS_SESSION_CLEANUP_OWNER ?? "monolith";
    if (owner !== "monolith" && owner !== "identity-worker")
      throw new Error("Invalid session maintenance owner.");
    if (owner !== this.owner) return;
    void this.schedulePrune();
    this.timer = setInterval(() => void this.schedulePrune(), 60 * 60_000);
    if (!this.keepAlive) this.timer.unref();
  }

  async onModuleDestroy() {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    await this.scheduled;
  }
  private schedulePrune() {
    if (this.stopping || this.scheduled) return;
    this.scheduled = this.prune()
      .then(() => undefined)
      .catch((error) => this.logFailure(error))
      .finally(() => {
        this.scheduled = undefined;
      });
  }

  async prune() {
    const deleted = await this.prisma.$executeRaw(
      Prisma.sql`
        DELETE FROM "auth_sessions"
        WHERE id IN (
          SELECT id
          FROM "auth_sessions"
          WHERE "expiresAt" < NOW()
             OR "revokedAt" < NOW() - INTERVAL '7 days'
          ORDER BY COALESCE("revokedAt", "expiresAt") ASC, id ASC
          LIMIT 1000
        )
      `,
    );
    if (deleted > 0) {
      this.logger.log({ event: "auth.sessions.pruned", deleted });
    }
    return deleted;
  }

  private logFailure(error: unknown) {
    this.logger.error({
      event: "auth.sessions.prune_failed",
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
