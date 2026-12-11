import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import { AuthSessionCleanupService } from "./auth-session-cleanup.service";

export const IDENTITY_CLEANUP_ADMISSION = Symbol("IDENTITY_CLEANUP_ADMISSION");
export type IdentityCleanupAdmission = () => boolean;

/** Dedicated logical owner; SQL credentials fence versions that do not cooperate with this lock. */
@Injectable()
export class IdentitySessionCleanupWorker extends AuthSessionCleanupService {
  protected override readonly keepAlive = true;
  protected override readonly owner = "identity-worker" as const;
  private pending?: Promise<number>;
  private draining = false;
  constructor(
    @Inject(PrismaService) private readonly maintenanceDb: PrismaService,
    @Inject(IDENTITY_CLEANUP_ADMISSION)
    private readonly admission: IdentityCleanupAdmission | undefined,
  ) {
    super(maintenanceDb);
  }
  override prune(): Promise<number> {
    if (this.draining) return Promise.resolve(0);
    if (this.pending) return this.pending;
    if (!this.admitted()) return Promise.resolve(0);
    const work = this.maintenanceDb.$transaction(
      async (tx) => {
        const [lock] = await tx.$queryRaw<Array<{ acquired: boolean }>>(
          Prisma.sql`SELECT pg_try_advisory_xact_lock(hashtext('trixus.identity.session-cleanup.v1')) AS acquired`,
        );
        if (!lock.acquired) return 0;
        // Pool/lock waits may outlive locally proven ownership. Do not begin a new DELETE then.
        if (!this.admitted()) return 0;
        // Same retention and bounded batch as the legacy owner, within this transaction.
        return new AuthSessionCleanupService(tx as unknown as PrismaService).prune();
      },
      { maxWait: 5000, timeout: 30000 },
    );
    this.pending = work;
    void work
      .finally(() => {
        if (this.pending === work) this.pending = undefined;
      })
      .catch(() => undefined);
    return work;
  }
  private admitted() {
    try {
      return !this.draining && this.admission?.() === true;
    } catch {
      return false;
    }
  }
  override async onModuleDestroy() {
    this.draining = true;
    await super.onModuleDestroy();
    // Shutdown drains work; lifecycle logging already reports failures of a scheduled prune.
    await this.pending?.catch(() => undefined);
  }
}
