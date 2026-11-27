import {
  Controller,
  Get,
  Global,
  Inject,
  Injectable,
  Module,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaModule } from "../prisma/prisma.module";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class ServiceReadiness {
  private readonly probes = new Map<string, () => Promise<boolean>>();
  private readonly pending = new Map<string, Promise<boolean>>();

  register(name: string, probe: () => Promise<boolean>) {
    if (!/^[a-z][a-z0-9_]*$/.test(name) || name === "database" || this.probes.has(name))
      throw new Error("Invalid or duplicate readiness probe.");
    this.probes.set(name, probe);
  }
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}
  async snapshot() {
    const probes = new Map(this.probes);
    probes.set("database", async () => {
      await this.prisma.$queryRaw`SELECT 1`;
      return true;
    });
    for (const [name, probe] of probes) {
      if (this.pending.has(name)) continue;
      const query = Promise.resolve()
        .then(probe)
        .then(
          (value) => value === true,
          () => false,
        );
      this.pending.set(name, query);
      void query.finally(() => {
        if (this.pending.get(name) === query) this.pending.delete(name);
      });
    }
    const work = Promise.all(
      [...probes.keys()].map(async (name) => [name, await this.pending.get(name)] as const),
    );
    const requested = Number(this.config.get<string>("TRIXUS_READINESS_TIMEOUT_MS") ?? 2000);
    const budget =
      Number.isSafeInteger(requested) && requested >= 100 && requested <= 10000 ? requested : 2000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), budget);
    });
    const results = await Promise.race([work, timeout]);
    if (timer) clearTimeout(timer);
    const checks = Object.fromEntries(
      results
        ? results.map(([name, ok]) => [name, ok ? "ok" : "unavailable"])
        : [...probes.keys()].map((name) => [name, "unavailable"]),
    );
    return { status: results?.every(([, ok]) => ok) ? "ok" : "not_ready", checks };
  }
}
@Controller("health")
export class ServiceReadinessController {
  constructor(@Inject(ServiceReadiness) private readonly readiness: ServiceReadiness) {}
  @Get(["", "ready"])
  async ready() {
    const result = await this.readiness.snapshot();
    if (result.status !== "ok") throw new ServiceUnavailableException(result);
    return result;
  }
}
/** Dependency probes: no business modules, credentials in responses, migrations, Redis or workers. */
@Global()
@Module({
  imports: [PrismaModule],
  controllers: [ServiceReadinessController],
  providers: [ServiceReadiness],
  exports: [ServiceReadiness],
})
export class ServiceReadinessModule {}
