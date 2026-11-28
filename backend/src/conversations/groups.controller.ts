import { foldedSearchWhere } from "../common/search-where";
import {
  upsertGroupContact,
  groupContactNameMutation,
} from "../directory/group-contact.participant";
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  Logger,
  Patch,
  NotFoundException,
  Param,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { IsArray, IsIn, IsOptional, IsString, IsUUID, Length, MaxLength } from "class-validator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RequireAnyPermission, RequirePermissions } from "../auth/permissions.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";
import { connectionIdAccess, conversationChatScopeAccess } from "../auth/connection-access";
import {
  ConversationStatus,
  ConversationType,
  MessagingConnectionStatus,
  MessagingProviderType,
  Prisma,
} from "../generated/prisma";
import { EvolutionClient } from "../messaging/evolution/evolution.client";
import { MessagingProviderError } from "../messaging/messaging.contracts";
import { PrismaService } from "../prisma/prisma.service";
import { lockActiveDepartmentForConversation } from "../departments/department-conversation-lock";
import { GroupsSyncService } from "./groups-sync.service";
import { groupConversationLockKey } from "./group-conversation-identity";
import { ConfirmDeletionDto } from "../common/deletion-impact";
import { ConversationPurgeService } from "./conversation-purge.service";
import { contactPhoneDuplicateCandidates, normalizePhone } from "../crm/phone-normalization";

class ListGroupsQueryDto {
  @IsOptional()
  @IsString()
  q?: string;

  @IsOptional()
  @IsString()
  connectionId?: string;

  @IsOptional()
  @IsString()
  page?: string;

  @IsOptional()
  @IsString()
  pageSize?: string;
}

class CreateGroupDto {
  @IsString()
  @Length(2, 120)
  name!: string;

  @IsUUID()
  connectionId!: string;

  @IsArray()
  @IsUUID(undefined, { each: true })
  participantContactIds!: string[];

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsString()
  imageDataUrl?: string;
}

class SyncGroupsDto {
  @IsOptional()
  @IsUUID()
  connectionId?: string;
}

class UpdateGroupNameDto {
  @IsString()
  @Length(2, 120)
  name!: string;
}

class UpdateGroupDescriptionDto {
  @IsString()
  @Length(0, 2000)
  description!: string;
}

class UpdateGroupParticipantsDto {
  @IsIn(["add", "remove"])
  action!: "add" | "remove";

  @IsOptional()
  @IsArray()
  @IsUUID(undefined, { each: true })
  participantContactIds?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  participantIds?: string[];
}

class UpdateGroupAdminsDto {
  @IsIn(["promote", "demote"])
  action!: "promote" | "demote";

  @IsArray()
  @IsString({ each: true })
  participantIds!: string[];
}

const groupInclude = {
  contact: true,
  connection: true,
  participants: {
    where: { active: true },
    orderBy: [{ isSuperAdmin: "desc" }, { isAdmin: "desc" }, { displayName: "asc" }],
  },
} satisfies Prisma.ConversationInclude;

const groupSummaryInclude = {
  contact: {
    select: {
      name: true,
      avatarUrl: true,
    },
  },
  connection: {
    select: {
      id: true,
      name: true,
      externalReference: true,
      status: true,
      color: true,
      ownerExternalId: true,
      ownerPhoneNormalized: true,
    },
  },
  participants: {
    where: { active: true, OR: [{ isAdmin: true }, { isSuperAdmin: true }] },
    select: {
      active: true,
      externalParticipantId: true,
      lid: true,
      phone: true,
      isAdmin: true,
      isSuperAdmin: true,
    },
  },
  _count: {
    select: {
      participants: { where: { active: true } },
    },
  },
} satisfies Prisma.ConversationInclude;

type GroupConversation = Prisma.ConversationGetPayload<{ include: typeof groupInclude }>;
type GroupConversationSummary = Prisma.ConversationGetPayload<{
  include: typeof groupSummaryInclude;
}>;
const EMPTY_GROUP_FILTER_VALUE = "__empty__";
const visibleGroupConnectionWhere: Prisma.ConversationWhereInput = {
  OR: [{ connectionId: null }, { connection: { is: { archivedAt: null } } }],
};

function groupListWhere(query: ListGroupsQueryDto, current: AuthenticatedUser) {
  const q = query.q?.trim();
  const qDigits = q?.replace(/\D/g, "") ?? "";
  const filterWithoutConnection = query.connectionId === EMPTY_GROUP_FILTER_VALUE;
  const filters: Prisma.ConversationWhereInput[] = [
    visibleGroupConnectionWhere,
    conversationChatScopeAccess(current),
  ];
  if (q) {
    filters.push({
      OR: [
        { groupName: { contains: q, mode: "insensitive" } },
        { externalChatId: { contains: q, mode: "insensitive" } },
        { contact: { name: { contains: q, mode: "insensitive" } } },
        { participants: { some: { displayName: { contains: q, mode: "insensitive" } } } },
        ...(qDigits ? [{ participants: { some: { phone: { contains: qDigits } } } }] : []),
      ],
    });
  }
  return {
    tenantId: current.tenantId,
    archivedAt: null,
    conversationType: ConversationType.GROUP,
    AND: filters,
    ...(filterWithoutConnection
      ? { connectionId: null }
      : query.connectionId
        ? { connectionId: query.connectionId }
        : {}),
  } satisfies Prisma.ConversationWhereInput;
}

@Controller("groups")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class GroupsController {
  private readonly logger = new Logger(GroupsController.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(EvolutionClient) private readonly evolution: EvolutionClient,
    @Inject(GroupsSyncService) private readonly groupsSync: GroupsSyncService,
    @Inject(ConversationPurgeService) private readonly conversationPurge: ConversationPurgeService,
  ) {}

  @Get()
  @RequirePermissions("groups.read")
  async list(@Query() query: ListGroupsQueryDto, @CurrentUser() current: AuthenticatedUser) {
    const { page, pageSize, skip } = pagination(query);
    const where = await foldedSearchWhere(
      this.prisma,
      "Conversation",
      { tenantId: current.tenantId },
      groupListWhere(query, current),
    );
    const [items, total] = await this.prisma.$transaction([
      this.prisma.conversation.findMany({
        where,
        orderBy: [{ groupName: "asc" }, { contact: { name: "asc" } }, { createdAt: "desc" }],
        skip,
        take: pageSize,
        include: groupInclude,
      }),
      this.prisma.conversation.count({ where }),
    ]);
    const uniqueItems = distinctGroupConversations(items, !query.connectionId);
    return paginated(
      uniqueItems.map((item) => serializeGroup(item)),
      Math.max(uniqueItems.length, total - (items.length - uniqueItems.length)),
      page,
      pageSize,
    );
  }

  @Get("summary")
  @RequireAnyPermission("groups.read", "messages.send")
  async listSummary(@Query() query: ListGroupsQueryDto, @CurrentUser() current: AuthenticatedUser) {
    const startedAt = Date.now();
    const { page, pageSize, skip } = pagination(query);
    const q = query.q?.trim();
    const where = await foldedSearchWhere(
      this.prisma,
      "Conversation",
      { tenantId: current.tenantId },
      groupListWhere(query, current),
    );

    const [items, total] = await this.prisma.$transaction([
      this.prisma.conversation.findMany({
        where,
        orderBy: [{ groupName: "asc" }, { contact: { name: "asc" } }, { createdAt: "desc" }],
        skip,
        take: pageSize,
        include: groupSummaryInclude,
      }),
      this.prisma.conversation.count({ where }),
    ]);

    this.logger.debug({
      event: "groups.list",
      durationMs: Date.now() - startedAt,
      returned: items.length,
      total,
      page,
      pageSize,
      filteredByConnection: Boolean(query.connectionId),
      searched: Boolean(q),
    });

    const uniqueItems = distinctGroupConversations(items, !query.connectionId);
    return paginated(
      uniqueItems.map((item) => serializeGroupSummary(item)),
      Math.max(uniqueItems.length, total - (items.length - uniqueItems.length)),
      page,
      pageSize,
    );
  }

  @Get("options/instances")
  @RequireAnyPermission("groups.read", "messages.send")
  async instanceOptions(@CurrentUser() current: AuthenticatedUser) {
    const connections = await this.prisma.messagingConnection.findMany({
      where: {
        tenantId: current.tenantId,
        archivedAt: null,
        ...connectionIdAccess(current),
        status: {
          in: [MessagingConnectionStatus.CONNECTED, MessagingConnectionStatus.DISCONNECTED],
        },
      },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        color: true,
        externalReference: true,
      },
    });
    return connections.map((connection) => ({
      id: connection.id,
      value: connection.id,
      name: connection.name,
      color: connection.color,
      externalReference: connection.externalReference,
    }));
  }

  @Get(":id")
  @RequirePermissions("groups.read")
  async detail(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    const group = await this.prisma.conversation.findFirst({
      where: {
        AND: [visibleGroupConnectionWhere, conversationChatScopeAccess(current)],
        id,
        tenantId: current.tenantId,
        archivedAt: null,
        conversationType: ConversationType.GROUP,
      },
      include: groupInclude,
    });
    if (!group) throw new NotFoundException("Grupo não encontrado.");
    return serializeGroup(group);
  }

  @Post()
  @RequirePermissions("groups.create")
  async create(@Body() dto: CreateGroupDto, @CurrentUser() current: AuthenticatedUser) {
    if (dto.participantContactIds.length < 1) {
      throw new BadRequestException("Selecione ao menos um participante.");
    }
    const connection = await this.prisma.messagingConnection.findFirst({
      where: {
        tenantId: current.tenantId,
        archivedAt: null,
        AND: [{ id: dto.connectionId }, connectionIdAccess(current)],
        providerType: MessagingProviderType.EVOLUTION,
        status: MessagingConnectionStatus.CONNECTED,
      },
    });
    if (!connection?.externalReference) {
      throw new BadRequestException("Selecione uma instância WhatsApp conectada.");
    }
    const departmentId = await this.resolveGroupDepartmentId(connection.id, current);

    const contacts = await this.prisma.contact.findMany({
      where: {
        tenantId: current.tenantId,
        id: { in: dto.participantContactIds },
        archivedAt: null,
        NOT: { normalizedPhone: { startsWith: "group:" } },
      },
      select: { id: true, name: true, phone: true, normalizedPhone: true },
    });
    if (!contacts.length) throw new BadRequestException("Nenhum participante valido encontrado.");

    const description = dto.description?.trim() ?? "";
    const imageDataUrl = validateGroupImageDataUrl(dto.imageDataUrl);
    const result = await this.evolution.createGroup({
      instanceName: connection.externalReference,
      subject: dto.name.trim(),
      participants: contacts.map((contact) =>
        providerNumber(contact.normalizedPhone || contact.phone),
      ),
    });
    const groupJid = result.groupJid;
    if (!groupJid)
      throw new BadRequestException("Evolution não retornou o identificador do grupo.");

    const group = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${groupConversationLockKey(
        {
          tenantId: current.tenantId,
          connectionId: connection.id,
          externalChatId: groupJid,
        },
      )}, 0))`;
      const contact = await upsertGroupContact(tx, {
        tenantId: current.tenantId,
        groupJid,
        name: dto.name.trim(),
        instance: connection.externalReference,
        avatarUrl: imageDataUrl ?? undefined,
      });

      const existingConversation = await tx.conversation.findFirst({
        where: {
          tenantId: current.tenantId,
          connectionId: connection.id,
          externalChatId: groupJid,
          conversationType: ConversationType.GROUP,
        },
      });
      let conversationDepartmentId = existingConversation?.departmentId ?? null;
      if (
        !conversationDepartmentId ||
        !(await lockActiveDepartmentForConversation(tx, {
          tenantId: current.tenantId,
          departmentId: conversationDepartmentId,
          connectionId: connection.id,
        }))
      ) {
        conversationDepartmentId = (await lockActiveDepartmentForConversation(tx, {
          tenantId: current.tenantId,
          departmentId,
          connectionId: connection.id,
        }))
          ? departmentId
          : null;
      }
      if (!conversationDepartmentId) {
        throw new BadRequestException("Selecione um departamento permitido no Chat.");
      }
      const conversation = existingConversation
        ? await tx.conversation.update({
            where: { tenantId_id: { tenantId: current.tenantId, id: existingConversation.id } },
            data: {
              contactId: contact.id,
              groupName: dto.name.trim(),
              groupImageUrl: imageDataUrl ?? undefined,
              groupMetadataJson: {
                ...groupMetadataObject(existingConversation.groupMetadataJson),
                description,
              },
              isGroup: true,
              conversationType: ConversationType.GROUP,
              departmentId: conversationDepartmentId,
              archivedAt: null,
            },
            include: groupInclude,
          })
        : await tx.conversation.create({
            data: {
              tenantId: current.tenantId,
              contactId: contact.id,
              connectionId: connection.id,
              status: ConversationStatus.ABERTA,
              isGroup: true,
              conversationType: ConversationType.GROUP,
              departmentId,
              externalChatId: groupJid,
              externalGroupId: groupJid,
              groupName: dto.name.trim(),
              groupImageUrl: imageDataUrl ?? undefined,
              groupMetadataJson: { description },
              inboxArchivedAt: null,
            },
            include: groupInclude,
          });

      for (const participant of contacts) {
        await tx.conversationParticipant.upsert({
          where: {
            tenantId_conversationId_externalParticipantId: {
              tenantId: current.tenantId,
              conversationId: conversation.id,
              externalParticipantId: providerNumber(
                participant.normalizedPhone || participant.phone,
              ),
            },
          },
          update: {
            phone: providerNumber(participant.normalizedPhone || participant.phone),
            displayName: participant.name,
            active: true,
            lastSeenAt: new Date(),
          },
          create: {
            tenantId: current.tenantId,
            conversationId: conversation.id,
            externalParticipantId: providerNumber(participant.normalizedPhone || participant.phone),
            phone: providerNumber(participant.normalizedPhone || participant.phone),
            displayName: participant.name,
          },
        });
      }

      const ownerExternalId = connection.ownerExternalId?.trim() || null;
      const ownerPhone = onlyDigits(connection.ownerPhoneNormalized ?? "") || null;
      if (ownerExternalId || ownerPhone) {
        const existingOwner = await tx.conversationParticipant.findFirst({
          where: {
            tenantId: current.tenantId,
            conversationId: conversation.id,
            OR: [
              ...(ownerExternalId
                ? [{ externalParticipantId: ownerExternalId }, { lid: ownerExternalId }]
                : []),
              ...(ownerPhone ? [{ phone: ownerPhone }, { externalParticipantId: ownerPhone }] : []),
            ],
          },
        });
        const ownerData = {
          externalParticipantId: ownerExternalId ?? ownerPhone!,
          phone: ownerPhone,
          lid: ownerExternalId?.toLowerCase().includes("@lid") ? ownerExternalId : null,
          displayName: connection.name,
          isAdmin: true,
          isSuperAdmin: true,
          active: true,
          lastSeenAt: new Date(),
        };
        if (existingOwner) {
          await tx.conversationParticipant.update({
            where: { id: existingOwner.id },
            data: ownerData,
          });
        } else {
          await tx.conversationParticipant.create({
            data: {
              tenantId: current.tenantId,
              conversationId: conversation.id,
              ...ownerData,
            },
          });
        }
      }

      return tx.conversation.findUniqueOrThrow({
        where: { tenantId_id: { tenantId: current.tenantId, id: conversation.id } },
        include: groupInclude,
      });
    });

    const warnings: string[] = [];
    if (imageDataUrl) {
      try {
        await retryNewGroupMetadataUpdate(() =>
          this.evolution.updateGroupPicture({
            instanceName: connection.externalReference!,
            groupJid,
            image: imageDataUrl,
          }),
        );
      } catch {
        warnings.push("A foto não pôde ser aplicada no WhatsApp, mas o grupo foi criado.");
      }
    }
    if (description) {
      try {
        await retryNewGroupMetadataUpdate(() =>
          this.evolution.updateGroupDescription({
            instanceName: connection.externalReference!,
            groupJid,
            description,
          }),
        );
      } catch {
        warnings.push("A descrição não pôde ser aplicada no WhatsApp, mas o grupo foi criado.");
      }
    }

    return { ...serializeGroup(group), warnings };
  }

  @Patch(":id/name")
  @RequirePermissions("groups.update")
  async updateName(
    @Param("id") id: string,
    @Body() dto: UpdateGroupNameDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    const group = await this.resolveManagedGroup(id, current);
    assertCanManageGroupParticipants(group);
    const name = dto.name.trim();
    await this.evolution.updateGroupSubject({
      instanceName: group.connection!.externalReference!,
      groupJid: group.externalChatId!,
      subject: name,
    });
    const updated = await this.prisma.conversation.update({
      where: { tenantId_id: { tenantId: current.tenantId, id: group.id } },
      data: {
        groupName: name,
        groupSubjectUpdatedAt: new Date(),
        contact: groupContactNameMutation(name),
      },
      include: groupInclude,
    });
    return serializeGroup(updated);
  }

  @Patch(":id/description")
  @RequirePermissions("groups.update")
  async updateDescription(
    @Param("id") id: string,
    @Body() dto: UpdateGroupDescriptionDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    const group = await this.resolveManagedGroup(id, current);
    assertCanManageGroupParticipants(group);
    const description = dto.description.trim();
    await this.evolution.updateGroupDescription({
      instanceName: group.connection!.externalReference!,
      groupJid: group.externalChatId!,
      description,
    });
    const updated = await this.prisma.conversation.update({
      where: { tenantId_id: { tenantId: current.tenantId, id: group.id } },
      data: { groupMetadataJson: { ...groupMetadataObject(group.groupMetadataJson), description } },
      include: groupInclude,
    });
    return serializeGroup(updated);
  }

  @Post(":id/participants")
  @RequirePermissions("groups.update")
  async updateParticipants(
    @Param("id") id: string,
    @Body() dto: UpdateGroupParticipantsDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    const group = await this.resolveManagedGroup(id, current);
    assertCanManageGroupParticipants(group);
    if (dto.action === "add") {
      const contactIds = [...new Set(dto.participantContactIds ?? [])];
      if (!contactIds.length) throw new BadRequestException("Selecione ao menos um contato.");
      const contacts = await this.prisma.contact.findMany({
        where: {
          tenantId: current.tenantId,
          id: { in: contactIds },
          archivedAt: null,
          active: true,
          NOT: { normalizedPhone: { startsWith: "group:" } },
        },
        select: { id: true, name: true, phone: true, normalizedPhone: true },
      });
      if (!contacts.length) throw new BadRequestException("Nenhum contato valido encontrado.");
      const numbers = contacts.map((contact) =>
        providerNumber(contact.normalizedPhone || contact.phone),
      );
      await this.evolution.updateGroupParticipants({
        instanceName: group.connection!.externalReference!,
        groupJid: group.externalChatId!,
        action: "add",
        participants: numbers,
      });
      const now = new Date();
      for (const contact of contacts) {
        const participantId = providerNumber(contact.normalizedPhone || contact.phone);
        await this.prisma.conversationParticipant.upsert({
          where: {
            tenantId_conversationId_externalParticipantId: {
              tenantId: current.tenantId,
              conversationId: group.id,
              externalParticipantId: participantId,
            },
          },
          update: {
            phone: participantId,
            displayName: contact.name,
            active: true,
            lastSeenAt: now,
          },
          create: {
            tenantId: current.tenantId,
            conversationId: group.id,
            externalParticipantId: participantId,
            phone: participantId,
            displayName: contact.name,
            lastSeenAt: now,
          },
        });
      }
    } else {
      const participantIds = [...new Set(dto.participantIds ?? [])];
      if (!participantIds.length) {
        throw new BadRequestException("Selecione ao menos um participante.");
      }
      assertParticipantTargetsCanBeManaged(group, participantIds);
      await this.evolution.updateGroupParticipants({
        instanceName: group.connection!.externalReference!,
        groupJid: group.externalChatId!,
        action: "remove",
        participants: participantIds,
      });
      await this.prisma.conversationParticipant.updateMany({
        where: {
          tenantId: current.tenantId,
          conversationId: group.id,
          externalParticipantId: { in: participantIds },
        },
        data: { active: false, isAdmin: false, isSuperAdmin: false, lastSeenAt: new Date() },
      });
    }
    return this.reloadGroup(group.id, current);
  }

  @Post(":id/admins")
  @RequirePermissions("groups.update")
  async updateAdmins(
    @Param("id") id: string,
    @Body() dto: UpdateGroupAdminsDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    const group = await this.resolveManagedGroup(id, current);
    assertCanManageGroupParticipants(group);
    const participantIds = [...new Set(dto.participantIds)];
    if (!participantIds.length) {
      throw new BadRequestException("Selecione ao menos um participante.");
    }
    assertParticipantTargetsCanBeManaged(group, participantIds);
    await this.evolution.updateGroupParticipants({
      instanceName: group.connection!.externalReference!,
      groupJid: group.externalChatId!,
      action: dto.action,
      participants: participantIds,
    });
    await this.prisma.conversationParticipant.updateMany({
      where: {
        tenantId: current.tenantId,
        conversationId: group.id,
        externalParticipantId: { in: participantIds },
      },
      data: { isAdmin: dto.action === "promote", lastSeenAt: new Date() },
    });
    return this.reloadGroup(group.id, current);
  }

  @Get(":id/deletion-impact")
  @RequirePermissions("groups.leave")
  async deletionImpact(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    const group = await this.resolveManagedGroup(id, current);
    return this.conversationPurge.conversationImpact(group.id, current.tenantId);
  }

  @Post(":id/leave")
  @RequirePermissions("groups.leave")
  async leave(
    @Param("id") id: string,
    @Body() dto: ConfirmDeletionDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    const group = await this.resolveManagedGroup(id, current);
    const impact = await this.conversationPurge.conversationImpact(group.id, current.tenantId);
    if (dto.snapshotToken !== impact.snapshotToken) {
      return {
        status: "changed" as const,
        impact,
        message: "Os vínculos mudaram desde a última verificação. Revise antes de confirmar.",
      };
    }
    try {
      await this.evolution.leaveGroup({
        instanceName: group.connection!.externalReference!,
        groupJid: group.externalChatId!,
      });
    } catch (error) {
      if (!isEvolutionGroupAlreadyAbsent(error)) throw error;
    }
    return this.conversationPurge.purgeConversation(group.id, dto.snapshotToken, current.tenantId);
  }

  @Post("sync")
  @RequirePermissions("groups.update")
  async sync(@Body() dto: SyncGroupsDto | undefined, @CurrentUser() current: AuthenticatedUser) {
    if (
      current.roleKey !== "tenant_admin" &&
      dto?.connectionId &&
      !(current.connectionIds ?? []).includes(dto.connectionId)
    ) {
      throw new ForbiddenException("Instância não permitida para este perfil de acesso.");
    }
    return this.groupsSync.sync({
      tenantId: current.tenantId,
      connectionId: dto?.connectionId,
      ...(current.roleKey === "tenant_admin" ? {} : { connectionIds: current.connectionIds ?? [] }),
    });
  }

  private async resolveManagedGroup(id: string, current: AuthenticatedUser) {
    const group = await this.prisma.conversation.findFirst({
      where: {
        AND: [visibleGroupConnectionWhere, conversationChatScopeAccess(current)],
        id,
        tenantId: current.tenantId,
        archivedAt: null,
        conversationType: ConversationType.GROUP,
      },
      include: groupInclude,
    });
    if (!group) throw new NotFoundException("Grupo não encontrado.");
    if (!group.externalChatId?.endsWith("@g.us") || !group.connection?.externalReference) {
      throw new BadRequestException("Grupo sem instância WhatsApp conectada.");
    }
    if (group.connection.status !== MessagingConnectionStatus.CONNECTED) {
      throw new BadRequestException("A instância do grupo precisa estar conectada.");
    }
    return group;
  }

  private async resolveGroupDepartmentId(connectionId: string, current: AuthenticatedUser) {
    const scope = (current.chatScopes ?? []).find((item) => item.connectionId === connectionId);
    const allowedDepartmentIds =
      current.roleKey === "tenant_admin" || scope?.allDepartments
        ? null
        : (scope?.departmentIds ??
          (current.chatScopes === undefined && (current.connectionIds ?? []).includes(connectionId)
            ? current.chatDepartmentIds
            : []) ??
          []);
    const department = await this.prisma.department.findFirst({
      where: {
        tenantId: current.tenantId,
        active: true,
        ...(allowedDepartmentIds ? { id: { in: allowedDepartmentIds } } : {}),
      },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    if (!department) {
      throw new BadRequestException("Selecione um departamento permitido no Chat.");
    }
    return department.id;
  }

  private async reloadGroup(id: string, current: AuthenticatedUser) {
    const group = await this.prisma.conversation.findFirst({
      where: {
        AND: [visibleGroupConnectionWhere, conversationChatScopeAccess(current)],
        id,
        tenantId: current.tenantId,
        archivedAt: null,
        conversationType: ConversationType.GROUP,
      },
      include: groupInclude,
    });
    if (!group) throw new NotFoundException("Grupo não encontrado.");
    return serializeGroup(group);
  }
}

function serializeGroup(group: GroupConversation) {
  const name = group.groupName || group.contact.name || "Grupo WhatsApp";
  const activeParticipants = group.participants.filter((participant) => participant.active);
  const canManageParticipants = groupCanManageParticipants(group);
  return {
    id: group.id,
    tenantId: group.tenantId,
    conversationId: group.id,
    contactId: group.contactId,
    name,
    externalChatId: group.externalChatId,
    imageUrl: group.groupImageUrl || group.contact.avatarUrl,
    description: groupDescription(group.groupMetadataJson),
    createdAt: groupCreatedAt(group),
    updatedAt: group.updatedAt,
    participantsCount: activeParticipants.length,
    canManageParticipants,
    connection: group.connection
      ? {
          id: group.connection.id,
          name: group.connection.name,
          externalReference: group.connection.externalReference,
          status: group.connection.status,
          color: group.connection.color,
        }
      : null,
    participants: activeParticipants.map((participant) => ({
      id: participant.id,
      name: participant.displayName || participant.phone || participant.externalParticipantId,
      phone: participant.phone,
      externalParticipantId: participant.externalParticipantId,
      isAdmin: participant.isAdmin,
      isSuperAdmin: participant.isSuperAdmin,
      isCurrentInstance: currentInstanceParticipant(group) === participant,
      active: participant.active,
      lastSeenAt: participant.lastSeenAt,
    })),
    lastMessagePreview: group.lastMessagePreview,
    lastMessageAt: group.lastMessageAt,
  };
}

function assertCanManageGroupParticipants(group: GroupConversation) {
  if (groupCanManageParticipants(group)) return;
  throw new ForbiddenException(
    "A instância conectada não possui privilégio para gerenciar participantes deste grupo.",
  );
}

type ParticipantIdentity = Pick<
  GroupConversation["participants"][number],
  "active" | "externalParticipantId" | "lid" | "phone" | "isAdmin" | "isSuperAdmin"
>;
type ConnectionIdentity = Pick<
  NonNullable<GroupConversation["connection"]>,
  "ownerExternalId" | "ownerPhoneNormalized"
> | null;
function groupCanManageParticipants(group: {
  participants: ParticipantIdentity[];
  connection: ConnectionIdentity;
}) {
  const participant = currentInstanceParticipant(group);
  return Boolean(participant && (participant.isAdmin || participant.isSuperAdmin));
}

function assertParticipantTargetsCanBeManaged(group: GroupConversation, participantIds: string[]) {
  const requested = new Set(participantIds);
  const targets = group.participants.filter(
    (participant) => participant.active && requested.has(participant.externalParticipantId),
  );
  if (targets.length !== requested.size) {
    throw new BadRequestException("Um ou mais participantes não pertencem ao grupo.");
  }
  if (targets.some((participant) => participant.isSuperAdmin)) {
    throw new ForbiddenException("O criador do grupo não pode ser removido ou rebaixado.");
  }
  if (targets.some((participant) => participant === currentInstanceParticipant(group))) {
    throw new ForbiddenException("A própria conta de suporte não pode ser alterada por esta ação.");
  }
}

function currentInstanceParticipant(group: {
  participants: ParticipantIdentity[];
  connection: ConnectionIdentity;
}) {
  if (!group.connection) return null;
  const participants = group.participants.filter((item) => item.active);
  const owner = group.connection.ownerExternalId?.trim().toLowerCase();
  const exact = owner
    ? participants.filter((item) => item.externalParticipantId.trim().toLowerCase() === owner)
    : [];
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;
  const aliases = owner
    ? participants.filter((item) => item.lid?.trim().toLowerCase() === owner)
    : [];
  if (aliases.length === 1) return aliases[0];
  if (aliases.length > 1) return null;
  const candidates = participants.filter((item) =>
    participantMatchesConnection(item, group.connection),
  );
  return candidates.length === 1 ? candidates[0] : null;
}

function participantMatchesConnection(
  participant: ParticipantIdentity,
  connection: ConnectionIdentity,
) {
  if (!connection) return false;
  const ownerExternalId = connection.ownerExternalId?.trim().toLowerCase();
  const participantIds = [participant.externalParticipantId, participant.lid]
    .filter((value): value is string => Boolean(value))
    .map((value) => value.trim().toLowerCase());
  if (ownerExternalId && participantIds.includes(ownerExternalId)) return true;
  const ownerPhones = participantIdentityPhoneCandidates(connection.ownerPhoneNormalized);
  if (!ownerPhones.length) return false;
  const participantPhones = participantIdentityPhoneCandidates(
    participant.phone,
    participant.externalParticipantId,
  );
  return ownerPhones.some((candidate) => participantPhones.includes(candidate));
}

function participantIdentityPhoneCandidates(...values: Array<string | null | undefined>) {
  const candidates = new Set<string>();
  for (const value of values) {
    if (!value || value.toLowerCase().includes("@lid")) continue;
    const raw = value.split("@")[0]?.split(":")[0] ?? value;
    const digits = onlyDigits(raw);
    if (!digits) continue;
    for (const candidate of [raw, digits, `+${digits}`]) {
      try {
        for (const normalized of contactPhoneDuplicateCandidates(normalizePhone(candidate))) {
          candidates.add(normalized);
        }
      } catch {
        // Identificadores do provedor que não são telefones válidos não participam do vínculo.
      }
    }
  }
  return [...candidates];
}

function serializeGroupSummary(group: GroupConversationSummary) {
  const name = group.groupName || group.contact.name || "Grupo WhatsApp";
  return {
    id: group.id,
    tenantId: group.tenantId,
    conversationId: group.id,
    contactId: group.contactId,
    name,
    externalChatId: group.externalChatId,
    imageUrl: group.groupImageUrl || group.contact.avatarUrl,
    description: groupDescription(group.groupMetadataJson),
    createdAt: groupCreatedAt(group),
    updatedAt: group.updatedAt,
    participantsCount: group._count.participants,
    canManageParticipants: groupCanManageParticipants(group),
    connection: group.connection
      ? {
          id: group.connection.id,
          name: group.connection.name,
          externalReference: group.connection.externalReference,
          status: group.connection.status,
          color: group.connection.color,
        }
      : null,
    lastMessagePreview: group.lastMessagePreview,
    lastMessageAt: group.lastMessageAt,
  };
}

function distinctGroupConversations<
  T extends {
    id: string;
    connectionId: string | null;
    externalChatId: string | null;
  },
>(groups: T[], mergeConnections = false) {
  const seen = new Set<string>();
  return groups.filter((group) => {
    const externalChatId = group.externalChatId?.trim().toLowerCase();
    const key =
      group.connectionId && externalChatId
        ? mergeConnections
          ? externalChatId
          : `${group.connectionId}:${externalChatId}`
        : `conversation:${group.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function groupDescription(value: Prisma.JsonValue | null) {
  const metadata = groupMetadataObject(value);
  const description = metadata.description;
  return typeof description === "string" ? description : null;
}

function groupMetadataObject(value: Prisma.JsonValue | null) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, Prisma.JsonValue>)
    : {};
}

async function retryNewGroupMetadataUpdate(operation: () => Promise<unknown>) {
  let lastError: unknown;
  for (const delayMs of [350, 700, 0]) {
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (!shouldRetryNewGroupMetadataUpdate(error)) throw error;
    }
  }
  throw lastError;
}

function shouldRetryNewGroupMetadataUpdate(error: unknown) {
  return error instanceof MessagingProviderError && (error.retryable || error.httpStatus === 404);
}

function isEvolutionGroupAlreadyAbsent(error: unknown) {
  return (
    error instanceof MessagingProviderError &&
    (error.httpStatus === 404 ||
      /not found|not participant|already left|não encontrado/i.test(error.message))
  );
}

function validateGroupImageDataUrl(value: string | undefined) {
  if (!value) return undefined;
  const match = value.match(/^data:image\/(png|jpeg|jpg|webp);base64,([a-z0-9+/=]+)$/i);
  if (!match) throw new BadRequestException("Selecione uma imagem válida.");
  const image = Buffer.from(match[2], "base64");
  if (!image.length || image.length > 2 * 1024 * 1024) {
    throw new BadRequestException("A imagem deve ter no máximo 2 MB.");
  }
  return value;
}

function groupCreatedAt(group: Pick<GroupConversation, "groupMetadataJson" | "createdAt">) {
  const createdAt = metadataDate(group.groupMetadataJson, "createdAt");
  return createdAt ?? group.createdAt;
}

function metadataDate(value: Prisma.JsonValue | null, key: string) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value[key];
  if (typeof raw !== "string" || !raw) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function pagination(query: { page?: string; pageSize?: string }) {
  const page = Math.max(1, Number(query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 12));
  return { page, pageSize, skip: (page - 1) * pageSize };
}

function paginated<T>(items: T[], total: number, page: number, pageSize: number) {
  return { items, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

function onlyDigits(value: string) {
  return value.replace(/\D/g, "");
}

function providerNumber(value: string) {
  return value.endsWith("@s.whatsapp.net") ? value : onlyDigits(value);
}
