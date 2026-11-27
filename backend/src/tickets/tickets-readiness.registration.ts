import { Inject, Injectable, OnModuleInit } from "@nestjs/common";
import { ServiceReadiness } from "../health/service-readiness.module";
import { RealtimeService } from "../realtime/realtime.service";
import { FileStorageProvider } from "./storage/file-storage.provider";

@Injectable()
export class TicketsReadinessRegistration implements OnModuleInit {
  constructor(
    @Inject(ServiceReadiness) private readonly readiness: ServiceReadiness,
    @Inject(FileStorageProvider) private readonly storage: FileStorageProvider,
    @Inject(RealtimeService) private readonly realtime: RealtimeService,
  ) {}
  onModuleInit() {
    this.readiness.register("storage", async () => (await this.storage.readiness()).ok);
    this.readiness.register("realtime", async () => {
      const config = this.realtime.config;
      return (
        !config.enabled ||
        (config.redisAdapterEnabled && (await this.realtime.sharedAdapterReadiness()))
      );
    });
  }
}
