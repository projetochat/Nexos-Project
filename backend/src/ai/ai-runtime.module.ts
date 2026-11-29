import { Module } from "@nestjs/common";
import { ChatPortsModule } from "../service-composition/chat-ports.module";
import { AiService } from "./ai.service";
import { AiProviderService } from "./ai-provider.service";
import { AiCredentialEncryptionService } from "./ai-credential-encryption.service";
import { AiRuntimeService } from "./ai-runtime.service";
@Module({
  imports: [ChatPortsModule],
  providers: [AiService, AiProviderService, AiCredentialEncryptionService, AiRuntimeService],
  exports: [AiService, AiRuntimeService, AiCredentialEncryptionService],
})
export class AiRuntimeModule {}
