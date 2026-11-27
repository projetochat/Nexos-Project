import { MetaMessagingProvider } from "./meta/meta-messaging.provider";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { MessagingProviderType } from "../generated/prisma";
import {
  capabilityForMessageType,
  MessagingErrorCode,
  MessagingProvider,
  MessagingProviderError,
} from "./messaging.contracts";
import { DevelopmentMessagingProvider } from "./development-messaging.provider";
import { EvolutionMessagingProvider } from "./evolution/evolution-messaging.provider";

@Injectable()
export class MessagingProviderRegistry {
  private readonly providers = new Map<MessagingProviderType, MessagingProvider>();

  constructor(
    @Inject(DevelopmentMessagingProvider)
    developmentProvider: DevelopmentMessagingProvider,
    @Inject(EvolutionMessagingProvider)
    evolutionProvider: EvolutionMessagingProvider,
    @Optional() @Inject(MetaMessagingProvider) metaProvider?: MetaMessagingProvider,
  ) {
    this.register(developmentProvider);
    this.register(evolutionProvider);
    if (metaProvider) this.register(metaProvider);
  }

  resolve(providerType: MessagingProviderType) {
    const provider = this.providers.get(providerType);
    if (!provider) {
      throw new MessagingProviderError(
        MessagingErrorCode.PROVIDER_NOT_CONFIGURED,
        "Messaging provider is not configured.",
      );
    }
    return provider;
  }

  assertSupports(
    provider: MessagingProvider,
    type: Parameters<typeof capabilityForMessageType>[0],
  ) {
    const capability = capabilityForMessageType(type);
    if (!capability || !provider.capabilities.includes(capability)) {
      throw new MessagingProviderError(
        MessagingErrorCode.UNSUPPORTED_MESSAGE_TYPE,
        "Messaging provider does not support this message type.",
      );
    }
  }

  private register(provider: MessagingProvider) {
    this.providers.set(provider.type, provider);
  }
}
