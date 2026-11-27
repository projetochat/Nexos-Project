import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { PrismaModule } from "../prisma/prisma.module";
import { IdentitySessionCleanupWorker } from "../auth/identity-session-cleanup.worker";

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), PrismaModule],
  providers: [IdentitySessionCleanupWorker],
})
export class IdentityMaintenanceModule {}
