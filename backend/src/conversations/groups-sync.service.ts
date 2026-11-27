import {
  upsertGroupContact,
  fillGroupContactPicture,
} from "../directory/group-contact.participant";
import { Inject, Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import {
  ConversationStatus,
  ConversationType,
  MessagingConnectionStatus,
  MessagingProviderType,
} from "../generated/prisma";
import { lockActiveDepartmentForConversation } from "../departments/department-conversation-lock";
import { EvolutionClient } from "../messaging/evolution/evolution.client";
import type { EvolutionContact } from "../messaging/evolution/evolution.types";
import { PrismaService } from "../prisma/prisma.service";
import { contactPhoneDuplicateCandidates, normalizePhone } from "../crm/phone-normalization";
import { groupConversationLockKey } from "./group-conversation-identity";

type EvolutionGroupSnapshot = Awaited<ReturnType<EvolutionClient["fetchGroups"]>>[number];
type GroupSyncInput = {
  tenantId: string;
  connectionId?: string;
  connectionIds?: string[];
  includeParticipants?: boolean;
};

type GroupPictureTarget = {
  tenantId: string;
  contactId: string;
  conversationId: string;
  instanceName: string;
  groupJid: string;
  expectedGroupImageUrl: string | null;
  expectedContactAvatarUrl: string | null;
};

@Injectable()
export class GroupsSyncService implements OnModuleDestroy {
  private readonly logger = new Logger(GroupsSyncService.name);
  private readonly queuedPictureKeys = new Set<string>();
  private readonly recentPictureAttempts = new Map<string, number>();
  private pendingPictures: GroupPictureTarget[] = [];
  private drainingPictures = false;
  private stopping = false;
  private pictureWork?: Promise<void>;
  private pictureDrainTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(EvolutionClient) private readonly evolution: EvolutionClient,
  ) {}

  async onModuleDestroy() {
    this.stopping = true;
    if (this.pictureDrainTimer) clearTimeout(this.pictureDrainTimer);
    await this.pictureWork;
    this.pendingPictures = [];
    this.queuedPictureKeys.clear();
  }

  async reconcileGroupParticipantNames(input: { tenantId: string; connectionIds?: string[] }) {
    const participants = await this.prisma.conversationParticipant.findMany({
      where: {
        tenantId: input.tenantId,
        active: true,
        conversation: {
          tenantId: input.tenantId,
          archivedAt: null,
          conversationType: ConversationType.GROUP,
          ...(input.connectionIds ? { connectionId: { in: input.connectionIds } } : {}),
        },
      },
      select: {
        id: true,
        phone: true,
        externalParticipantId: true,
        displayName: true,
        conversation: {
          select: {
            connection: {
              select: { name: true, ownerPhoneNormalized: true },
            },
          },
        },
      },
    });
    if (!participants.length) return { updated: 0, checked: 0 };

    const participantCandidates = participants.map((participant) => ({
      id: participant.id,
      currentName: participant.displayName,
      ownerName: participant.conversation.connection?.name ?? null,
      ownerPhone: participant.conversation.connection?.ownerPhoneNormalized ?? null,
      candidates: participantPhoneCandidates(participant.phone, participant.externalParticipantId),
    }));
    const allPhoneCandidates = [
      ...new Set(participantCandidates.flatMap((participant) => participant.candidates)),
    ];
    const contacts = allPhoneCandidates.length
      ? await this.prisma.contact.findMany({
          where: {
            tenantId: input.tenantId,
            archivedAt: null,
            normalizedPhone: { in: allPhoneCandidates },
            NOT: { normalizedPhone: { startsWith: "group:" } },
          },
          select: { name: true, normalizedPhone: true },
        })
      : [];
    const contactByPhone = new Map(
      contacts.map((contact) => [contact.normalizedPhone, contact.name]),
    );

    let updated = 0;
    for (const participant of participantCandidates) {
      const resolvedName = resolveParticipantDisplayName(participant, contactByPhone);
      if (!resolvedName || resolvedName === participant.currentName) continue;
      await this.prisma.conversationParticipant.updateMany({
        where: { tenantId: input.tenantId, id: participant.id },
        data: { displayName: resolvedName },
      });
      updated += 1;
    }

    return { updated, checked: participants.length };
  }

  async sync(input: GroupSyncInput) {
    const startedAt = Date.now();
    const connections = await this.prisma.messagingConnection.findMany({
      where: {
        tenantId: input.tenantId,
        archivedAt: null,
        providerType: MessagingProviderType.EVOLUTION,
        status: MessagingConnectionStatus.CONNECTED,
        ...(input.connectionId
          ? { id: input.connectionId }
          : input.connectionIds
            ? { id: { in: input.connectionIds } }
            : {}),
      },
    });

    const includeParticipants = input.includeParticipants ?? true;
    const result = {
      synced: 0,
      created: 0,
      updated: 0,
      failed: 0,
      connections: connections.length,
      groups: 0,
      participants: 0,
      inactiveParticipants: 0,
      participantNamesUpdated: 0,
      unavailable: 0,
      includeParticipants,
    };

    for (const connection of connections) {
      if (!connection.externalReference) continue;
      await this.markConnectionSyncing(input.tenantId, connection.id);
      let connectionFailed = false;
      let connectionSynced = 0;
      try {
        const departmentId = await this.groupDepartmentId(input.tenantId, connection.id);
        const groups = await this.evolution.fetchGroups({
          instanceName: connection.externalReference,
          getParticipants: includeParticipants,
        });
        result.groups += groups.length;
        const providerParticipantNames = includeParticipants
          ? await this.safeProviderParticipantNames(connection.externalReference)
          : new Map<string, string>();

        const groupResults = await mapWithConcurrency(
          groups,
          GROUP_SYNC_CONCURRENCY,
          async (group) => {
            const detailedGroup = includeParticipants
              ? await this.safeGroupInfo(connection.externalReference!, group)
              : group;
            return this.upsertSyncedGroup(
              input.tenantId,
              {
                id: connection.id,
                name: connection.name,
                externalReference: connection.externalReference!,
                ownerExternalId: connection.ownerExternalId,
                ownerPhoneNormalized: connection.ownerPhoneNormalized,
              },
              departmentId,
              enrichGroupParticipantNames(detailedGroup, providerParticipantNames),
            );
          },
        );

        for (const groupResult of groupResults) {
          if (groupResult.status === "fulfilled") {
            if (groupResult.value.skipped) continue;
            result.synced += 1;
            connectionSynced += 1;
            result.participants += groupResult.value.participants;
            result.inactiveParticipants += groupResult.value.inactiveParticipants;
            if (groupResult.value.created) result.created += 1;
            else result.updated += 1;
          } else {
            connectionFailed = true;
            result.failed += 1;
            this.logger.warn(
              `Nao foi possivel sincronizar um grupo da instancia ${connection.id}: ${
                groupResult.reason instanceof Error
                  ? groupResult.reason.message
                  : String(groupResult.reason)
              }`,
            );
          }
        }
        if (!connectionFailed) {
          result.unavailable += await this.archiveUnavailableGroups(
            input.tenantId,
            connection.id,
            groups.map((group) => group.groupJid),
          );
        }
      } catch (error) {
        connectionFailed = true;
        result.failed += 1;
        await this.markConnectionSyncFinished(
          input.tenantId,
          connection.id,
          "ERROR",
          connectionSynced,
          error,
        );
        this.logger.warn(
          `Nao foi possivel buscar grupos da instancia ${connection.id}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        continue;
      }

      await this.markConnectionSyncFinished(
        input.tenantId,
        connection.id,
        connectionFailed ? "PARTIAL_ERROR" : "SUCCESS",
        connectionSynced,
        connectionFailed ? "Alguns grupos não puderam ser sincronizados." : null,
      );
    }

    if (includeParticipants) {
      const reconciliation = await this.reconcileGroupParticipantNames({
        tenantId: input.tenantId,
        ...(input.connectionId
          ? { connectionIds: [input.connectionId] }
          : input.connectionIds
            ? { connectionIds: input.connectionIds }
            : {}),
      });
      result.participantNamesUpdated = reconciliation.updated;
    }

    this.logger.debug({
      event: "groups.sync",
      durationMs: Date.now() - startedAt,
      connectionId: input.connectionId ?? null,
      connections: result.connections,
      groups: result.groups,
      participants: result.participants,
      failed: result.failed,
      includeParticipants,
    });
    return result;
  }

  private async safeGroupInfo(instanceName: string, group: EvolutionGroupSnapshot) {
    try {
      const detail = await this.evolution.findGroupInfo({
        instanceName,
        groupJid: group.groupJid,
      });
      if (!detail) return group;
      const detailParticipants = detail.participants ?? [];
      return {
        ...group,
        subject: detail.subject ?? detail.name ?? group.subject,
        imageUrl: group.imageUrl ?? detail.imageUrl,
        createdAt: group.createdAt ?? detail.createdAt,
        descriptionPresent: detail.descriptionPresent || group.descriptionPresent,
        description: detail.descriptionPresent ? detail.description : group.description,
        participants: mergeGroupParticipants(group.participants, detailParticipants),
      };
    } catch {
      return group;
    }
  }

  private async safeProviderParticipantNames(instanceName: string) {
    try {
      return providerParticipantNamesByIdentity(
        await this.evolution.findContacts({ instanceName }),
      );
    } catch (error) {
      this.logger.warn(
        `Nao foi possivel consultar nomes de contatos da instancia ${instanceName}: ${errorMessage(error)}`,
      );
      return new Map<string, string>();
    }
  }

  private enqueueGroupPicture(target: GroupPictureTarget) {
    if (this.stopping) return;
    const key = `${target.tenantId}:${target.conversationId}`;
    const now = Date.now();
    const lastAttempt = this.recentPictureAttempts.get(key);
    if (
      this.queuedPictureKeys.has(key) ||
      (lastAttempt && now - lastAttempt < GROUP_PICTURE_RETRY_INTERVAL_MS)
    ) {
      return;
    }
    this.queuedPictureKeys.add(key);
    this.pendingPictures.push(target);
    if (this.pendingPictures.length > 100) {
      const overflow = this.pendingPictures.splice(0, this.pendingPictures.length - 100);
      for (const item of overflow)
        this.queuedPictureKeys.delete(`${item.tenantId}:${item.conversationId}`);
    }
    this.schedulePictureDrain();
  }

  private schedulePictureDrain() {
    if (this.stopping || this.pictureDrainTimer || this.drainingPictures) return;
    this.pictureDrainTimer = setTimeout(() => {
      this.pictureDrainTimer = null;
      this.pictureWork = this.drainPictures();
    }, 250);
  }

  private async drainPictures() {
    if (this.drainingPictures) return;
    this.drainingPictures = true;
    try {
      while (!this.stopping && this.pendingPictures.length) {
        const target = this.pendingPictures.shift();
        if (!target) break;
        const key = `${target.tenantId}:${target.conversationId}`;
        this.queuedPictureKeys.delete(key);
        this.recentPictureAttempts.set(key, Date.now());
        const imageUrl = await this.safeGroupPicture(target.instanceName, target.groupJid);
        if (!imageUrl) continue;
        await this.prisma.$transaction([
          fillGroupContactPicture(
            this.prisma,
            target.tenantId,
            target.contactId,
            imageUrl,
            target.expectedContactAvatarUrl,
          ),
          this.prisma.conversation.updateMany({
            where: {
              tenantId: target.tenantId,
              id: target.conversationId,
              groupImageUrl: target.expectedGroupImageUrl,
            },
            data: { groupImageUrl: imageUrl },
          }),
        ]);
      }
    } catch (error) {
      this.logger.warn(
        `Nao foi possivel sincronizar fotos de grupos em segundo plano: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    } finally {
      this.drainingPictures = false;
      this.trimRecentPictureAttempts(Date.now());
      if (this.pendingPictures.length) this.schedulePictureDrain();
    }
  }

  private async safeGroupPicture(instanceName: string, groupJid: string) {
    try {
      return await this.evolution.fetchProfilePictureUrl({ instanceName, number: groupJid });
    } catch {
      return null;
    }
  }

  private trimRecentPictureAttempts(now: number) {
    for (const [key, attemptedAt] of this.recentPictureAttempts) {
      if (now - attemptedAt > GROUP_PICTURE_RETRY_INTERVAL_MS) {
        this.recentPictureAttempts.delete(key);
      }
    }
  }

  private async markConnectionSyncing(tenantId: string, connectionId: string) {
    await this.prisma.messagingConnection.updateMany({
      where: { tenantId, id: connectionId },
      data: { groupsSyncStatus: "SYNCING", groupsSyncError: null },
    });
  }

  private async archiveUnavailableGroups(
    tenantId: string,
    connectionId: string,
    activeGroupJids: string[],
  ) {
    const result = await this.prisma.conversation.updateMany({
      where: {
        tenantId,
        connectionId,
        conversationType: ConversationType.GROUP,
        archivedAt: null,
        externalChatId: activeGroupJids.length
          ? { not: null, notIn: activeGroupJids }
          : { not: null },
      },
      data: { archivedAt: new Date() },
    });
    return result.count;
  }

  private async markConnectionSyncFinished(
    tenantId: string,
    connectionId: string,
    status: "SUCCESS" | "PARTIAL_ERROR" | "ERROR",
    syncedCount: number,
    error: unknown,
  ) {
    await this.prisma.messagingConnection.updateMany({
      where: { tenantId, id: connectionId },
      data: {
        groupsLastSyncedAt: new Date(),
        groupsSyncStatus: status,
        groupsSyncError: error ? errorMessage(error) : null,
        groupsSyncedCount: syncedCount,
      },
    });
  }

  private async upsertSyncedGroup(
    tenantId: string,
    connection: {
      id: string;
      name: string;
      externalReference: string;
      ownerExternalId: string | null;
      ownerPhoneNormalized: string | null;
    },
    departmentId: string | null,
    group: EvolutionGroupSnapshot,
  ) {
    const now = new Date();
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${groupConversationLockKey(
        {
          tenantId,
          connectionId: connection.id,
          externalChatId: group.groupJid,
        },
      )}, 0))`;
      const existingConversation = await tx.conversation.findFirst({
        where: {
          tenantId,
          connectionId: connection.id,
          externalChatId: group.groupJid,
          conversationType: ConversationType.GROUP,
        },
        orderBy: { createdAt: "desc" },
      });
      let conversationDepartmentId = existingConversation?.departmentId ?? null;
      if (
        !conversationDepartmentId ||
        !(await lockActiveDepartmentForConversation(tx, {
          tenantId,
          departmentId: conversationDepartmentId,
          connectionId: connection.id,
        }))
      ) {
        conversationDepartmentId =
          departmentId &&
          (await lockActiveDepartmentForConversation(tx, {
            tenantId,
            departmentId,
            connectionId: connection.id,
          }))
            ? departmentId
            : null;
      }
      const contact = await upsertGroupContact(tx, {
        tenantId,
        groupJid: group.groupJid,
        name: group.subject,
        instance: connection.externalReference,
        avatarUrl: group.imageUrl ?? undefined,
      });

      const previousMetadata = groupMetadataObject(existingConversation?.groupMetadataJson);
      const metadata = {
        ...previousMetadata,
        syncedAt: now.toISOString(),
        createdAt:
          group.createdAt?.toISOString() ??
          (typeof previousMetadata.createdAt === "string" ? previousMetadata.createdAt : null),
        ...(group.descriptionPresent ? { description: group.description ?? "" } : {}),
      };
      const conversation = existingConversation
        ? await tx.conversation.update({
            where: { tenantId_id: { tenantId, id: existingConversation.id } },
            data: {
              contactId: contact.id,
              groupName: group.subject,
              groupImageUrl: group.imageUrl ?? undefined,
              groupMetadataJson: metadata,
              isGroup: true,
              conversationType: ConversationType.GROUP,
              departmentId: conversationDepartmentId,
              archivedAt: null,
            },
          })
        : await tx.conversation.create({
            data: {
              tenantId,
              contactId: contact.id,
              connectionId: connection.id,
              status: ConversationStatus.ABERTA,
              isGroup: true,
              conversationType: ConversationType.GROUP,
              departmentId: conversationDepartmentId,
              externalChatId: group.groupJid,
              externalGroupId: group.groupJid,
              groupName: group.subject,
              groupImageUrl: group.imageUrl ?? undefined,
              groupMetadataJson: metadata,
              inboxArchivedAt: null,
            },
          });

      const participants = group.participants.filter(
        (participant) => participant.externalParticipantId,
      );
      const activeParticipantIds: string[] = [];
      for (const participant of participants) {
        const ownerPhoneCandidates = participantPhoneCandidates(connection.ownerPhoneNormalized);
        const participantCandidates = participantPhoneCandidates(participant.phone);
        const ownerExternalId = connection.ownerExternalId?.trim().toLowerCase();
        const isCurrentInstance =
          Boolean(
            ownerExternalId &&
            [participant.externalParticipantId, participant.lid]
              .filter((value): value is string => Boolean(value))
              .some((value) => value.trim().toLowerCase() === ownerExternalId),
          ) || ownerPhoneCandidates.some((candidate) => participantCandidates.includes(candidate));
        const exactParticipant = await tx.conversationParticipant.findFirst({
          where: {
            tenantId,
            conversationId: conversation.id,
            externalParticipantId: participant.externalParticipantId,
          },
        });
        let existingParticipant = exactParticipant;
        if (!existingParticipant && (participant.lid || participant.phone)) {
          existingParticipant = await tx.conversationParticipant.findFirst({
            where: {
              tenantId,
              conversationId: conversation.id,
              OR: [
                ...(participant.lid ? [{ lid: participant.lid }] : []),
                ...(participant.phone ? [{ phone: participant.phone }] : []),
              ],
            },
          });
        }
        const incomingName = meaningfulParticipantName(participant.displayName);
        const existingName = meaningfulParticipantName(existingParticipant?.displayName);
        const data = {
          externalParticipantId: participant.externalParticipantId,
          phone: participant.phone ?? existingParticipant?.phone ?? undefined,
          lid: participant.lid ?? existingParticipant?.lid ?? undefined,
          displayName:
            (isCurrentInstance ? connection.name : null) ??
            incomingName ??
            existingName ??
            undefined,
          isAdmin: participant.isAdmin,
          isSuperAdmin: participant.isSuperAdmin,
          active: true,
          lastSeenAt: now,
        };
        const savedParticipant = existingParticipant
          ? await tx.conversationParticipant.update({
              where: { id: existingParticipant.id },
              data,
            })
          : await tx.conversationParticipant.create({
              data: {
                tenantId,
                conversationId: conversation.id,
                ...data,
              },
            });
        activeParticipantIds.push(savedParticipant.id);
      }

      let inactiveParticipants = 0;
      if (participants.length) {
        const inactive = await tx.conversationParticipant.updateMany({
          where: {
            tenantId,
            conversationId: conversation.id,
            active: true,
            id: { notIn: activeParticipantIds },
          },
          data: { active: false },
        });
        inactiveParticipants = inactive.count;
      }

      return {
        skipped: false as const,
        contactId: contact.id,
        expectedGroupImageUrl: existingConversation?.groupImageUrl ?? null,
        expectedContactAvatarUrl: contact.avatarUrl ?? null,
        conversationId: conversation.id,
        created: !existingConversation,
        participants: participants.length,
        inactiveParticipants,
      };
    });

    if (result.skipped) return result;
    if (
      !group.imageUrl &&
      !isManualGroupPicture(result.expectedGroupImageUrl) &&
      !isManualGroupPicture(result.expectedContactAvatarUrl)
    ) {
      this.enqueueGroupPicture({
        tenantId,
        contactId: result.contactId,
        conversationId: result.conversationId,
        instanceName: connection.externalReference,
        groupJid: group.groupJid,
        expectedGroupImageUrl: result.expectedGroupImageUrl,
        expectedContactAvatarUrl: result.expectedContactAvatarUrl,
      });
    }

    return result;
  }

  private async groupDepartmentId(tenantId: string, connectionId: string) {
    const department = await this.prisma.department.findFirst({
      where: {
        tenantId,
        active: true,
        connections: { some: { connectionId } },
      },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    return department?.id ?? null;
  }
}

const GROUP_SYNC_CONCURRENCY = 4;
const GROUP_PICTURE_RETRY_INTERVAL_MS = 3 * 60 * 60 * 1000;

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      try {
        results[index] = { status: "fulfilled", value: await mapper(items[index]) };
      } catch (error) {
        results[index] = { status: "rejected", reason: error };
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  return results;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function participantPhoneCandidates(...values: Array<string | null | undefined>) {
  const candidates = new Set<string>();
  for (const value of values) {
    if (!value) continue;
    if (value.toLowerCase().includes("@lid")) continue;
    const raw = value.split("@")[0]?.split(":")[0] ?? value;
    const digits = raw.replace(/\D/g, "");
    if (!digits) continue;
    for (const candidate of [raw, digits, `+${digits}`]) {
      try {
        for (const normalized of contactPhoneDuplicateCandidates(normalizePhone(candidate))) {
          candidates.add(normalized);
        }
      } catch {
        // Ignore identifiers that are not valid phone numbers for the CRM catalog.
      }
    }
  }
  return [...candidates];
}

function mergeGroupParticipants(
  listed: EvolutionGroupSnapshot["participants"],
  detailed: EvolutionGroupSnapshot["participants"],
) {
  const merged = [...listed];
  for (const participant of detailed) {
    const incomingKeys = participantIdentityKeys(participant);
    const existingIndex = merged.findIndex((existing) =>
      participantIdentityKeys(existing).some((key) => incomingKeys.includes(key)),
    );
    if (existingIndex < 0) {
      merged.push(participant);
      continue;
    }
    const existing = merged[existingIndex];
    merged[existingIndex] = {
      ...existing,
      ...participant,
      phone: participant.phone ?? existing.phone,
      lid: participant.lid ?? existing.lid,
      displayName: participant.displayName ?? existing.displayName,
    };
  }
  return merged;
}

function participantIdentityKeys(participant: EvolutionGroupSnapshot["participants"][number]) {
  const keys = new Set<string>();
  for (const value of [participant.externalParticipantId, participant.lid]) {
    const normalized = value?.trim().toLowerCase();
    if (normalized) keys.add(`id:${normalized}`);
  }
  for (const phone of participantPhoneCandidates(
    participant.phone,
    participant.externalParticipantId,
  )) {
    keys.add(`phone:${phone}`);
  }
  return [...keys];
}

function enrichGroupParticipantNames(
  group: EvolutionGroupSnapshot,
  providerNames: Map<string, string>,
): EvolutionGroupSnapshot {
  return {
    ...group,
    participants: group.participants.map((participant) => {
      if (meaningfulParticipantName(participant.displayName)) return participant;
      const providerName = participantIdentityKeys(participant)
        .map((key) => providerNames.get(key))
        .find((name): name is string => Boolean(name));
      return providerName ? { ...participant, displayName: providerName } : participant;
    }),
  };
}

function providerParticipantNamesByIdentity(contacts: EvolutionContact[]) {
  const names = new Map<string, string>();
  for (const contact of contacts) {
    if (contact.isGroup || contact.type === "group") continue;
    const name = [
      contact.pushName,
      contact.verifiedName,
      contact.notify,
      contact.profileName,
      contact.displayName,
      contact.name,
      contact.contactName,
      contact.shortName,
    ]
      .map((value) => meaningfulParticipantName(value))
      .find((value): value is string => Boolean(value));
    if (!name) continue;

    const keys = new Set<string>();
    for (const value of [contact.id, contact.remoteJid]) {
      const normalized = value?.trim().toLowerCase();
      if (normalized) keys.add(`id:${normalized}`);
    }
    for (const phone of participantPhoneCandidates(contact.number, contact.remoteJid, contact.id)) {
      keys.add(`phone:${phone}`);
    }
    for (const key of keys) names.set(key, name);
  }
  return names;
}

function resolveParticipantDisplayName(
  participant: {
    currentName: string | null;
    ownerName: string | null;
    ownerPhone: string | null;
    candidates: string[];
  },
  contactByPhone: Map<string, string>,
) {
  const ownerCandidates = participantPhoneCandidates(participant.ownerPhone);
  if (ownerCandidates.some((candidate) => participant.candidates.includes(candidate)))
    return participant.ownerName;
  for (const candidate of participant.candidates) {
    const contactName = contactByPhone.get(candidate)?.trim();
    if (contactName) return contactName;
  }
  return null;
}

function meaningfulParticipantName(value: string | null | undefined) {
  const normalized = value?.trim();
  if (!normalized || /^\+?[\d\s().-]+$/.test(normalized)) return null;
  return normalized;
}

function groupMetadataObject(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function isManualGroupPicture(value: string | null) {
  return value?.trim().toLowerCase().startsWith("data:") ?? false;
}
