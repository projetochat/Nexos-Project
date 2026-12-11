import { TicketFileReconciliationProcessor } from "./ticket-file-reconciliation.processor";
import { TicketAttachmentRescanProcessor } from "./ticket-attachment-rescan.processor";
import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
  Optional,
} from "@nestjs/common";
import { TicketAttachmentCleanupProcessor } from "./ticket-attachment-cleanup.processor";
import { TicketPortalEmailOutbox } from "./ticket-portal-email.outbox";
import { TicketEventOutbox } from "./ticket-event.outbox";
/** Dedicated opt-in owner. APIs import passive ports, never this polling provider. */
@Injectable()
export class TicketProcessorsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(TicketProcessorsService.name);
  private readonly abort = new AbortController();
  private timer?: NodeJS.Timeout;
  private readonly running = new Map<string, Promise<void>>();
  constructor(
    @Inject(TicketPortalEmailOutbox) private readonly email: TicketPortalEmailOutbox,
    @Inject(TicketEventOutbox) private readonly events: TicketEventOutbox,
    @Inject(TicketAttachmentCleanupProcessor)
    private readonly cleanup: TicketAttachmentCleanupProcessor,
    @Inject(TicketAttachmentRescanProcessor)
    private readonly scans: TicketAttachmentRescanProcessor,
    @Inject(TicketFileReconciliationProcessor)
    private readonly files: TicketFileReconciliationProcessor,
    @Optional() private readonly ownershipAdmission: () => boolean = () => true,
  ) {}
  private admitted() {
    try {
      return this.ownershipAdmission() === true;
    } catch {
      return false;
    }
  }
  onApplicationBootstrap() {
    if (this.timer || this.abort.signal.aborted || !this.admitted()) return;
    if (process.env.TRIXUS_TICKETS_PROCESSORS_ENABLED !== "true") return;
    this.timer = setInterval(() => this.tick(), 1000);
    this.timer.unref();
    this.tick();
  }
  private launch(name: string, action: () => Promise<unknown>) {
    if (this.running.has(name) || this.abort.signal.aborted || !this.admitted()) return;
    const task = action()
      .then(() => undefined)
      .catch(() => {
        this.logger.warn({ event: "ticket.processors.retry_pending", processor: name });
      })
      .finally(() => {
        this.running.delete(name);
      });
    this.running.set(name, task);
  }
  private tick() {
    if (this.abort.signal.aborted || !this.admitted()) return;
    this.launch("events", () => this.events.processPending(25, this.abort.signal));
    this.launch("email", () => this.email.processPending(25, this.abort.signal));
    this.launch("cleanup", () => this.cleanup.processPending());
    if (process.env.TRIXUS_TICKET_ATTACHMENT_RECONCILE_ENABLED === "true")
      this.launch("reconciliation", () => this.files.processPending());
    if (process.env.TRIXUS_TICKET_ATTACHMENT_RESCAN_ENABLED === "true")
      this.launch("scans", () => this.scans.processPending(5, this.abort.signal));
  }
  async processPending() {
    this.tick();
    await Promise.all([...this.running.values()]);
  }
  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    this.abort.abort();
    await Promise.all([...this.running.values()]);
  }
}
