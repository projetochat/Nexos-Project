import { DynamicModule, Inject, Injectable, Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { RealtimeIntentDispatcher } from "../realtime/realtime-intent.dispatcher";
import { RealtimeIntentWorker } from "../realtime/realtime-intent.worker";
export const REALTIME_PROCESSOR_ADMISSION = Symbol("REALTIME_PROCESSOR_ADMISSION");
type Admission = () => boolean;
@Injectable()
class PreparedWorker extends RealtimeIntentWorker {
  constructor(
    @Inject(RealtimeIntentDispatcher) dispatcher: RealtimeIntentDispatcher,
    @Inject(REALTIME_PROCESSOR_ADMISSION) admission: Admission,
  ) {
    super(dispatcher, admission);
  }
}
@Module({})
export class RealtimeProcessorModule {
  constructor(@Inject(REALTIME_PROCESSOR_ADMISSION) _admission: Admission) {}
  static register(admission: Admission = () => false): DynamicModule {
    return {
      module: RealtimeProcessorModule,
      imports: [PrismaModule],
      controllers: [],
      providers: [
        { provide: REALTIME_PROCESSOR_ADMISSION, useValue: admission },
        RealtimeIntentDispatcher,
        { provide: RealtimeIntentWorker, useClass: PreparedWorker },
      ],
    };
  }
}
