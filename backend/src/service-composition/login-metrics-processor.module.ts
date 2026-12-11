import { DynamicModule, Inject, Module, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { LoginMetricsDispatcher } from "../login-metrics/login-metrics.dispatcher";
import { PrismaModule } from "../prisma/prisma.module";
import { PrismaService } from "../prisma/prisma.service";
export const LOGIN_METRICS_ADMISSION = Symbol("LOGIN_METRICS_ADMISSION");
type Admission = () => boolean;
@Injectable()
class PreparedWorker extends LoginMetricsDispatcher {
  constructor(
    @Inject(PrismaService) prisma: PrismaService,
    @Inject(ConfigService) config: ConfigService,
    @Inject(LOGIN_METRICS_ADMISSION) admission: Admission,
  ) {
    super(prisma, config, admission);
  }
  override onModuleInit() {
    if (process.env.TRIXUS_LOGIN_METRICS_PROCESSOR_ENABLED === "true") super.onModuleInit();
  }
}
@Module({})
export class LoginMetricsProcessorModule {
  constructor(@Inject(LOGIN_METRICS_ADMISSION) _admission: Admission) {}
  static register(admission: Admission = () => false): DynamicModule {
    return {
      module: LoginMetricsProcessorModule,
      imports: [PrismaModule],
      providers: [
        { provide: LOGIN_METRICS_ADMISSION, useValue: admission },
        { provide: LoginMetricsDispatcher, useClass: PreparedWorker },
      ],
    };
  }
}
