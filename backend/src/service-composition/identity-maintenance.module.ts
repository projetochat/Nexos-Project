import { Module, type DynamicModule } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { PrismaModule } from "../prisma/prisma.module";
import {
  IDENTITY_CLEANUP_ADMISSION,
  IdentitySessionCleanupWorker,
  type IdentityCleanupAdmission,
} from "../auth/identity-session-cleanup.worker";

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), PrismaModule],
  providers: [IdentitySessionCleanupWorker],
})
export class IdentityMaintenanceModule {
  static register(admission?: IdentityCleanupAdmission): DynamicModule {
    return {
      module: IdentityMaintenanceModule,
      providers: [{ provide: IDENTITY_CLEANUP_ADMISSION, useValue: admission ?? (() => false) }],
    };
  }
}
