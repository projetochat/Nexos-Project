import type { DeletionImpactPreview, DeletionResult } from "../common/deletion-impact";

/** Wire/participant shapes only: no service implementation, provider client or database access. */
export type ContactProfilePictureTarget = {
  id: string;
  tenantId: string;
  name: string;
  phone: string;
  normalizedPhone: string;
  avatarUrl: string | null;
  remoteJid?: string | null;
  instance: string | null;
  instanceIds: string[];
};
export type AgendaContact = {
  id?: string;
  remoteJid?: string;
  pushName?: string | null;
  name?: string | null;
  verifiedName?: string | null;
  notify?: string | null;
  contactName?: string | null;
  shortName?: string | null;
  displayName?: string | null;
  profileName?: string | null;
  number?: string | null;
  profilePictureUrl?: string | null;
  isGroup?: boolean;
  type?: string | null;
};
export interface ContactEnrichmentPort {
  enqueueMissing(input: { tenantId: string; contacts: ContactProfilePictureTarget[] }): void;
  enqueuePlaceholderNames(input: {
    tenantId: string;
    contacts: ContactProfilePictureTarget[];
  }): void;
  syncMissing(input: {
    tenantId: string;
    contacts: ContactProfilePictureTarget[];
  }): Promise<Map<string, string>>;
}
export interface DirectoryEventsPort {
  publishContactUpdated(input: { tenantId: string; contactId: string }): void;
  publishContactTagsUpdated(input: { tenantId: string; contactId: string; tags: unknown[] }): void;
  publishAssignmentUpdated(input: {
    tenantId: string;
    conversationId: string;
    previousMembershipId: string | null;
    membershipId: string | null;
    departmentId: string | null;
    updatedAt: Date | string;
  }): void;
  publishConversationUpdated(input: {
    tenantId: string;
    conversationId: string;
    notificationQueue?: "ativas" | "standby" | "fila" | "leads" | null;
    tagNotification?: boolean;
    reason: string;
  }): void;
}
export interface DirectoryAgendaPort {
  findContacts(input: { instanceName: string; tenantId?: string }): Promise<AgendaContact[]>;
}

export interface ContactPurgePort {
  contactImpact(id: string, tenantId: string): Promise<DeletionImpactPreview>;
  purgeContact(
    id: string,
    snapshotToken: string,
    tenantId: string,
  ): Promise<DeletionResult & { cleanup?: unknown }>;
}
