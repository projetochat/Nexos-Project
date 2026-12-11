import {
  Inject,
  Injectable,
  Optional,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { DirectoryRemoteBridge } from "../directory/directory-remote-bridge";
/** Chat owns this opt-in event delivery loop; Directory has no timer or queue worker. */
@Injectable()
export class DirectoryEventOutboxWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private stopping = false;
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(DirectoryRemoteBridge) private readonly bridge: DirectoryRemoteBridge,
    @Optional() private readonly ownershipAdmission: () => boolean = () => true,
  ) {}
  private admitted() {
    try {
      return !this.stopping && this.ownershipAdmission() === true;
    } catch {
      return false;
    }
  }
  onApplicationBootstrap() {
    if (this.stopping || this.timer || !this.admitted()) return;
    if (process.env.TRIXUS_DIRECTORY_EVENT_WORKER_ENABLED !== "true") return;
    this.timer = setInterval(() => void this.processPending().catch(() => undefined), 1000);
    this.timer.unref();
    void this.processPending().catch(() => undefined);
  }
  async onModuleDestroy() {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }
  processPending(limit = 25) {
    if (this.stopping || !this.admitted()) return Promise.resolve();
    if (this.running) return this.running;
    this.running = this.runPending(limit).finally(() => {
      this.running = undefined;
    });
    return this.running;
  }
  private async runPending(limit: number) {
    await this.prisma.outboxEvent.updateMany({
      where: {
        type: "directory.event.publish.requested",
        status: "PROCESSING",
        processingAt: { lt: new Date(Date.now() - 300000) },
        attempts: { lt: 25 },
      },
      data: {
        status: "FAILED",
        processingAt: null,
        lastError: "Interrupted directory event delivery",
      },
    });
    if (!this.admitted()) return;
    const events = await this.prisma.outboxEvent.findMany({
      where: {
        type: "directory.event.publish.requested",
        status: { in: ["PENDING", "FAILED"] },
        attempts: { lt: 25 },
      },
      orderBy: { createdAt: "asc" },
      take: limit,
    });
    for (const event of events) {
      if (!this.admitted()) return;
      const processingAt = new Date();
      const own = {
        id: event.id,
        tenantId: event.tenantId,
        type: "directory.event.publish.requested",
        status: "PROCESSING" as const,
        processingAt,
        attempts: event.attempts + 1,
      };
      const claimed = await this.prisma.outboxEvent.updateMany({
        where: {
          id: event.id,
          tenantId: event.tenantId,
          type: event.type,
          attempts: event.attempts,
          status: { in: ["PENDING", "FAILED"] },
        },
        data: { status: "PROCESSING", processingAt, attempts: { increment: 1 } },
      });
      if (claimed.count !== 1) continue;
      if (!this.admitted()) {
        // Delivery never started: settle only this claim as a known local abort, not an ACK.
        // Preserve its consumed attempt; attempt 25 still requires manual intervention.
        await this.prisma.outboxEvent.updateMany({
          where: own,
          data: {
            status: "FAILED",
            processingAt: null,
            lastError: "DIRECTORY_ADMISSION_ENDED_BEFORE_DELIVERY",
          },
        });
        return;
      }
      try {
        const p = event.payload as { operation?: unknown; input?: { tenantId?: unknown } } | null;
        if (
          !p ||
          typeof p.operation !== "string" ||
          !["event.contact", "event.tags", "event.assignment", "event.conversation"].includes(
            p.operation,
          ) ||
          p.input?.tenantId !== event.tenantId
        )
          throw new Error("Invalid event");
        await this.bridge.deliverEvent(p.operation, p.input);
        await this.prisma.outboxEvent.updateMany({
          where: own,
          data: {
            status: "PROCESSED",
            processedAt: new Date(),
            processingAt: null,
            lastError: null,
          },
        });
      } catch {
        await this.prisma.outboxEvent.updateMany({
          where: own,
          data: {
            status: "FAILED",
            processingAt: null,
            lastError: "Directory event delivery unavailable",
          },
        });
      }
    }
  }
}
