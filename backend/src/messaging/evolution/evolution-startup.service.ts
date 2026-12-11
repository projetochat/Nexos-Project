import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from "@nestjs/common";
import { assertEvolutionConfigured, evolutionConfigFromEnv } from "./evolution.config";
import { MessagingConnectionsService } from "../messaging-connections.service";

@Injectable()
export class EvolutionStartupService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EvolutionStartupService.name);
  private stopping = false;
  private work?: Promise<void>;
  private reconciliationTimer: NodeJS.Timeout | null = null;

  constructor(
    @Optional()
    @Inject(MessagingConnectionsService)
    private readonly connections?: MessagingConnectionsService,
    @Optional() private readonly ownershipAdmission: () => boolean = () => true,
  ) {}

  private admitted() {
    try {
      return this.ownershipAdmission() === true;
    } catch {
      return false;
    }
  }
  async onModuleInit() {
    if (this.stopping || this.reconciliationTimer || !this.admitted()) return;
    const config = evolutionConfigFromEnv();
    const evolutionEnabled = assertEvolutionConfigured(config);
    const webhookConfigured = !!config.webhookPublicUrl && !!config.webhookSecret;

    this.logger.log({
      event: "evolution.config.startup",
      evolutionConfigured: evolutionEnabled,
      webhookPublicUrlConfigured: !!config.webhookPublicUrl,
      EVOLUTION_WEBHOOK_SECRET: { configured: !!config.webhookSecret },
      integrationStatus: !evolutionEnabled ? "disabled" : webhookConfigured ? "ready" : "degraded",
    });

    if (evolutionEnabled && !webhookConfigured) {
      this.logger.warn({
        event: "evolution.config.degraded",
        reason: "WEBHOOK_CONFIGURATION_MISSING",
        webhookPublicUrlConfigured: !!config.webhookPublicUrl,
        EVOLUTION_WEBHOOK_SECRET: { configured: !!config.webhookSecret },
      });
    }

    if (evolutionEnabled && webhookConfigured && this.connections) {
      await this.scheduleReconciliation();
      if (this.stopping || this.reconciliationTimer || !this.admitted()) return;
      this.reconciliationTimer = setInterval(() => void this.scheduleReconciliation(), 10 * 60_000);
      this.reconciliationTimer.unref?.();
    }
  }

  async onModuleDestroy() {
    this.stopping = true;
    if (this.reconciliationTimer) clearInterval(this.reconciliationTimer);
    await this.work;
  }
  private scheduleReconciliation() {
    if (this.stopping || this.work || !this.admitted()) return this.work;
    this.work = this.reconcileWebhooks().finally(() => {
      this.work = undefined;
    });
    return this.work;
  }

  private async reconcileWebhooks() {
    try {
      const result = await this.connections?.reconcileConnectedWebhooks();
      if (!result || result.scanned === 0) return;
      this.logger.log({ event: "evolution.webhook.reconciliation_completed", ...result });
    } catch (error) {
      this.logger.warn({
        event: "evolution.webhook.reconciliation_failed",
        reason: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }
}
