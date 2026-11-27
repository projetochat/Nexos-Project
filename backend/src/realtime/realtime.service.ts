import { technicalTelemetry } from "../common/technical-telemetry";
import {
  roleChatDepartmentIds,
  roleChatPreferences,
  roleConnectionIds,
} from "../auth/connection-access";
import { conversationVisibilityWhere } from "../conversations/conversation-visibility";
import { pendingLeadVisibilityWhere } from "../leads/lead-visibility";
import { moduleAwarePermissions } from "../auth/effective-permissions";
import type { PermissionKey } from "../auth/permissions.constants";
import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnApplicationShutdown,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import Redis from "ioredis";
import type { Namespace, Server } from "socket.io";
import { createAdapter } from "@socket.io/redis-adapter";
import { PrismaService } from "../prisma/prisma.service";
import { realtimeConfig } from "./realtime.config";
import { realtimeEnvelope, RealtimeServerEvent } from "./realtime-events";
import { realtimeRooms } from "./realtime-rooms";
import { RealtimeSocketContext } from "./realtime-auth.service";

type EmitTarget =
  | { room: string }
  | { tenantId: string }
  | { membershipId: string }
  | { departmentId: string }
  | { conversationId: string }
  | { ticketId: string }
  | { campaignId: string };

type RealtimeHealth = {
  enabled: boolean;
  status: "up" | "down" | "degraded";
  adapter: "none" | "redis" | "redis_degraded";
  sockets: number;
  accepted: number;
  rejected: number;
  emitted: number;
  emitFailures: number;
  activeMemberships: number;
};

@Injectable()
export class RealtimeService implements OnModuleDestroy, OnApplicationShutdown {
  private stopping = false;
  private readonly pendingPublications = new Set<Promise<void>>();
  private adapterInstalled = false;
  private adapterClients: [Redis, Redis] | null = null;
  private readonly logger = new Logger(RealtimeService.name);
  private server: Server | Namespace | null = null;
  private readonly socketMemberships = new Map<string, RealtimeSocketContext>();
  private readonly membershipSockets = new Map<string, Set<string>>();
  private readonly typingTimers = new Map<string, NodeJS.Timeout>();
  private adapter: RealtimeHealth["adapter"] = "none";
  private accepted = 0;
  private rejected = 0;
  private emitted = 0;
  private emitFailures = 0;

  constructor(
    @Inject(ConfigService) private readonly configService: ConfigService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  isPublishingAvailable() {
    return !!this.server && !this.stopping && this.config.enabled;
  }

  get config() {
    return realtimeConfig(this.configService);
  }

  async attachServer(server: Server | Namespace) {
    this.server = server;
    const config = this.config;
    if (!config.enabled || !config.redisAdapterEnabled) return;

    const redisUrl = this.configService.get<string>("REDIS_URL") ?? "redis://localhost:6379";
    const pubClient = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: null });
    const subClient = pubClient.duplicate();
    this.adapterClients = [pubClient, subClient];
    try {
      await Promise.all([pubClient.connect(), subClient.connect()]);
      const adapterTarget = this.adapterTarget(server);
      adapterTarget.adapter(createAdapter(pubClient, subClient));
      this.adapterInstalled = true;
      this.adapter = "redis";
    } catch (error) {
      this.adapter = "redis_degraded";
      this.logger.warn({
        event: "realtime.redis_adapter.degraded",
        error: error instanceof Error ? error.message : "Redis adapter unavailable.",
      });
    }
  }

  /** A live dependency probe for independent processes; the legacy health contract is unchanged. */
  async sharedAdapterReadiness() {
    const clients = this.adapterClients;
    if (!this.adapterInstalled || !clients?.every((client) => client.status === "ready"))
      return false;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    try {
      const pong = await Promise.race([
        clients[0].ping(),
        new Promise<null>((resolve) => {
          deadline = setTimeout(() => resolve(null), 1000);
        }),
      ]);
      return pong === "PONG" && clients.every((client) => client.status === "ready");
    } catch {
      return false;
    } finally {
      if (deadline) clearTimeout(deadline);
    }
  }

  async onModuleDestroy() {
    this.stopping = true;
    for (const timer of this.typingTimers.values()) clearTimeout(timer);
    this.typingTimers.clear();
    await Promise.allSettled([...this.pendingPublications]);
    // Disconnect hooks still consume membership context and remove presence.
  }

  async onApplicationShutdown() {
    // Socket.IO has queued unsubscribe commands. QUIT drains them before closing the connection.
    const clients = this.adapterClients ?? [];
    this.adapterClients = null;
    this.adapterInstalled = false;
    await Promise.all(
      clients.map(async (client) => {
        let timer: NodeJS.Timeout | undefined;
        try {
          if (client.status === "ready")
            await Promise.race([
              client.quit(),
              new Promise<void>((resolve) => {
                timer = setTimeout(resolve, 1000);
              }),
            ]);
        } catch {
          /* Shutdown must also complete when Redis is unavailable. */
        } finally {
          if (timer) clearTimeout(timer);
          client.disconnect();
        }
      }),
    );
  }

  private adapterTarget(server: Server | Namespace): Server {
    const candidate = server as Server & { server?: Server };
    return typeof candidate.adapter === "function" ? candidate : candidate.server!;
  }

  async registerSocket(socketId: string, context: RealtimeSocketContext) {
    this.accepted += 1;
    this.socketMemberships.set(socketId, context);
    const sockets = this.membershipSockets.get(context.membershipId) ?? new Set<string>();
    const wasOffline = sockets.size === 0;
    sockets.add(socketId);
    this.membershipSockets.set(context.membershipId, sockets);
    await this.writePresence(context, "online");
    if (wasOffline) {
      this.publishPresence(context.tenantId, {
        membershipId: context.membershipId,
        userId: context.userId,
        status: "online",
      });
    }
  }

  async unregisterSocket(socketId: string) {
    const context = this.socketMemberships.get(socketId);
    if (!context) return;
    this.socketMemberships.delete(socketId);
    const sockets = this.membershipSockets.get(context.membershipId);
    sockets?.delete(socketId);
    if (!sockets || sockets.size === 0) {
      this.membershipSockets.delete(context.membershipId);
      await this.deletePresence(context);
      this.publishPresence(context.tenantId, {
        membershipId: context.membershipId,
        userId: context.userId,
        status: "offline",
      });
    }
  }

  rejectConnection() {
    this.rejected += 1;
    technicalTelemetry.event("realtime_connection_rejected");
  }

  private async currentConnectionScope(context: RealtimeSocketContext) {
    // D-L07-SESSION-01: a silent ordinary socket must obey its own session lifetime.
    // Do not inspect parentSessionId here: ADIADO-02 remains explicitly deferred.
    if (!context.impersonationSessionId) {
      if (!Number.isFinite(context.exp) || context.exp * 1000 <= Date.now()) {
        technicalTelemetry.event("realtime_session_blocked");
        return null;
      }
      if (context.sid) {
        const session = await this.prisma.authSession.findFirst({
          where: {
            id: context.sid,
            userId: context.userId,
            tenantId: context.tenantId,
            membershipId: context.membershipId,
            portalAccessId: context.portalAccessId ?? null,
            impersonationSessionId: null,
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          select: { id: true },
        });
        if (!session) {
          technicalTelemetry.event("realtime_session_blocked");
          return null;
        }
      }
    }
    const membership = await this.prisma.tenantMembership.findFirst({
      where: {
        id: context.membershipId,
        tenantId: context.tenantId,
        userId: context.userId,
        status: "ACTIVE",
        user: { status: "ACTIVE" },
        tenant: { status: { in: ["ACTIVE", "TRIAL"] } },
      },
      include: {
        tenant: true,
        role: { include: { permissions: { select: { permissionId: true } } } },
      },
    });
    if (!membership) return null;
    if (
      membership.tenant.authRevokedAt &&
      context.iatMs &&
      context.iatMs < membership.tenant.authRevokedAt.getTime()
    ) {
      return null;
    }
    if (context.impersonationSessionId) {
      const session = await this.prisma.impersonationSession.findFirst({
        where: {
          id: context.impersonationSessionId,
          actorUserId: context.actorPlatformUserId,
          tenantId: context.tenantId,
          impersonatedMembershipId: context.membershipId,
          status: "ACTIVE",
          expiresAt: { gt: new Date() },
        },
        select: { id: true },
      });
      if (!session) return null;
    }
    let effectiveRole = membership.role;
    let portalScope:
      | {
          customerId: string;
          contactId: string;
          departmentId: string | null;
          accessProfile: "FULL_ACCESS" | "MANAGER" | "COLLABORATOR";
        }
      | undefined;
    if (context.portalAccessId) {
      const portalAccess = await this.prisma.customerPortalAccess.findFirst({
        where: {
          id: context.portalAccessId,
          tenantId: context.tenantId,
          membershipId: context.membershipId,
          active: true,
          contact: { active: true, archivedAt: null },
          customer: { status: "ACTIVE", archivedAt: null },
          branch: { status: "ACTIVE", archivedAt: null },
          OR: [
            { accessProfile: "FULL_ACCESS" },
            { department: { active: true, archivedAt: null } },
          ],
        },
        select: {
          customerId: true,
          contactId: true,
          departmentId: true,
          accessProfile: true,
        },
      });
      if (!portalAccess) return null;
      const portalRole = await this.prisma.role.findUnique({
        where: { tenantId_key: { tenantId: context.tenantId, key: "customer_portal" } },
        include: { permissions: { select: { permissionId: true } } },
      });
      if (!portalRole?.active) return null;
      effectiveRole = portalRole;
      portalScope = portalAccess;
    }
    return {
      membershipId: membership.id,
      roleKey: effectiveRole.key,
      connectionIds: roleConnectionIds(effectiveRole),
      chatDepartmentIds: roleChatDepartmentIds(effectiveRole),
      chatScopes: roleChatPreferences(effectiveRole),
      permissions: await moduleAwarePermissions(
        this.prisma,
        context.tenantId,
        membership.tenant.featureOverrides,
        effectiveRole,
        membership.id,
      ),
      portalScope,
    };
  }

  async canAccessConversation(context: RealtimeSocketContext, conversationId: string) {
    const scope = await this.currentConnectionScope(context);
    if (!scope?.permissions.includes("conversations.read")) return false;
    return !!(await this.prisma.conversation.findFirst({
      where: {
        AND: [
          { id: conversationId, tenantId: context.tenantId, archivedAt: null },
          conversationVisibilityWhere(scope),
          pendingLeadVisibilityWhere(scope),
        ],
      },
      select: { id: true },
    }));
  }

  private async publishScoped<T>(
    room: string,
    event: RealtimeServerEvent,
    data: T,
    stable?: { eventId: string; occurredAt: Date },
  ) {
    if (!this.server) return;
    const payload = data as {
      conversationId?: string;
      connectionId?: string;
      contactId?: string;
      ticketId?: string;
    };
    const sockets = await this.server.in(room).fetchSockets();
    await Promise.all(
      sockets.map(async (socket) => {
        const context = socket.data.context as RealtimeSocketContext | undefined;
        if (!context) return;
        const scope = await this.currentConnectionScope(context);
        if (!scope) return;
        const requiredPermission = realtimeEventPermission(event);
        if (requiredPermission && !scope.permissions.includes(requiredPermission)) return;
        if (event.startsWith("ticket.") && scope.portalScope) {
          // The prepared durable path preserves the Portal HTTP visibility of notes.
          // Legacy publication is unchanged; it does not pass stable metadata.
          const comment = (data as { comment?: { internal?: boolean } }).comment;
          if (stable && event === "ticket.comment.created" && comment?.internal === true) return;
          if (!payload.ticketId) return;
          const ticket = await this.prisma.ticket.findFirst({
            where: {
              id: payload.ticketId,
              tenantId: context.tenantId,
              archivedAt: null,
              customerId: scope.portalScope.customerId,
              ...(scope.portalScope.accessProfile === "MANAGER"
                ? { customerDepartmentId: scope.portalScope.departmentId ?? "__missing__" }
                : scope.portalScope.accessProfile === "COLLABORATOR"
                  ? { requesterContactId: scope.portalScope.contactId }
                  : {}),
            },
            select: { id: true },
          });
          if (!ticket) return;
        }
        if (payload.conversationId) {
          const conversation = await this.prisma.conversation.findFirst({
            where: {
              AND: [
                { id: payload.conversationId, tenantId: context.tenantId },
                conversationVisibilityWhere(scope),
                pendingLeadVisibilityWhere(scope),
              ],
            },
            select: { id: true },
          });
          if (!conversation) return;
        } else if (payload.connectionId && scope.roleKey !== "tenant_admin") {
          if (!scope.connectionIds?.includes(payload.connectionId)) return;
        } else if (payload.contactId && scope.roleKey !== "tenant_admin") {
          const contact = await this.prisma.contact.findFirst({
            where: {
              id: payload.contactId,
              tenantId: context.tenantId,
            },
            select: { id: true },
          });
          if (!contact) return;
        }
        socket.emit(event, realtimeEnvelope(event, data, stable?.occurredAt, stable?.eventId));
      }),
    );
  }

  /** Await authorization and transport work for durable intents; does not certify client receipt. */
  async publishAwaitable<T>(
    target: EmitTarget,
    event: RealtimeServerEvent,
    data: T,
    stable: { eventId: string; occurredAt: Date },
  ) {
    if (this.stopping)
      throw new ServiceUnavailableException({ code: "TICKET_EVENT_TRANSPORT_UNAVAILABLE" });
    const task = (async () => {
      if (
        !this.server ||
        !this.config.enabled ||
        (this.config.redisAdapterEnabled && !(await this.sharedAdapterReadiness()))
      )
        throw new ServiceUnavailableException({ code: "TICKET_EVENT_TRANSPORT_UNAVAILABLE" });
      await this.publishScoped(targetRoom(target), event, data, stable);
    })();
    this.pendingPublications.add(task);
    try {
      await task;
    } finally {
      this.pendingPublications.delete(task);
    }
  }

  publish<T>(target: EmitTarget, event: RealtimeServerEvent, data: T) {
    const server = this.server;
    if (this.stopping || !server || !this.config.enabled) return;
    const room = targetRoom(target);
    // Every wire event, including presence and authorization, obeys current session scope.
    const task = this.publishScoped(room, event, data)
      .then(() => {
        this.emitted += 1;
      })
      .catch((error) => {
        this.emitFailures += 1;
        this.logger.warn({
          event: "realtime.emit_failed",
          roomType: room.split(":")[0],
          realtimeEvent: event,
          error: error instanceof Error ? error.message : "Emit failed.",
        });
      })
      .finally(() => this.pendingPublications.delete(task));
    this.pendingPublications.add(task);
  }

  publishPresence(
    tenantId: string,
    data: { membershipId: string; userId: string; status: string },
  ) {
    this.publish({ tenantId }, "presence.updated", data);
  }

  startTyping(context: RealtimeSocketContext, conversationId: string) {
    const key = `${context.membershipId}:${conversationId}`;
    this.clearTypingTimer(key);
    this.publish({ conversationId }, "typing.started", {
      conversationId,
      membershipId: context.membershipId,
      userId: context.userId,
    });
    this.typingTimers.set(
      key,
      setTimeout(() => this.stopTyping(context, conversationId), this.config.typingTtlMs),
    );
  }

  stopTyping(context: RealtimeSocketContext, conversationId: string) {
    const key = `${context.membershipId}:${conversationId}`;
    this.clearTypingTimer(key);
    this.publish({ conversationId }, "typing.stopped", {
      conversationId,
      membershipId: context.membershipId,
      userId: context.userId,
    });
  }

  async heartbeat(context: RealtimeSocketContext, status: "online" | "away" = "online") {
    await this.writePresence(context, status);
    this.publishPresence(context.tenantId, {
      membershipId: context.membershipId,
      userId: context.userId,
      status,
    });
  }

  health(): RealtimeHealth {
    const enabled = this.config.enabled;
    return {
      enabled,
      status: !enabled ? "down" : this.adapter === "redis_degraded" ? "degraded" : "up",
      adapter: this.adapter,
      sockets: this.socketMemberships.size,
      accepted: this.accepted,
      rejected: this.rejected,
      emitted: this.emitted,
      emitFailures: this.emitFailures,
      activeMemberships: this.membershipSockets.size,
    };
  }

  private async writePresence(context: RealtimeSocketContext, status: "online" | "away") {
    const ttl = Math.max(this.config.presenceTtlSeconds, 10);
    await this.prisma.$executeRaw`SELECT 1`;
    const redisUrl = this.configService.get<string>("REDIS_URL");
    if (!redisUrl) return;
    const client = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: null });
    try {
      await client.connect();
      await client.set(
        `trixus:presence:${context.tenantId}:${context.membershipId}`,
        JSON.stringify({ status, userId: context.userId, updatedAt: new Date().toISOString() }),
        "EX",
        ttl,
      );
    } catch {
      this.adapter = this.adapter === "redis" ? "redis_degraded" : this.adapter;
    } finally {
      client.disconnect();
    }
  }

  private async deletePresence(context: RealtimeSocketContext) {
    const redisUrl = this.configService.get<string>("REDIS_URL");
    if (!redisUrl) return;
    const client = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: null });
    try {
      await client.connect();
      await client.del(`trixus:presence:${context.tenantId}:${context.membershipId}`);
    } catch {
      this.adapter = this.adapter === "redis" ? "redis_degraded" : this.adapter;
    } finally {
      client.disconnect();
    }
  }

  private clearTypingTimer(key: string) {
    const timer = this.typingTimers.get(key);
    if (timer) clearTimeout(timer);
    this.typingTimers.delete(key);
  }
}

function targetRoom(target: EmitTarget) {
  if ("room" in target) return target.room;
  if ("tenantId" in target) return realtimeRooms.tenant(target.tenantId);
  if ("membershipId" in target) return realtimeRooms.membership(target.membershipId);
  if ("departmentId" in target) return realtimeRooms.department(target.departmentId);
  if ("ticketId" in target) return realtimeRooms.ticket(target.ticketId);
  if ("campaignId" in target) return `campaign:${target.campaignId}`;
  return realtimeRooms.conversation(target.conversationId);
}

function realtimeEventPermission(event: RealtimeServerEvent): PermissionKey | null {
  if (event === "schedule.updated") return "schedules.read";
  if (
    event.startsWith("message.") ||
    event.startsWith("conversation.") ||
    event.startsWith("typing.")
  ) {
    return "conversations.read";
  }
  if (event.startsWith("connection.")) return "connections.read";
  if (event.startsWith("contact.")) return "contacts.read";
  if (event.startsWith("lead.")) return "leads.read";
  if (event.startsWith("notification.")) return null;
  if (event.startsWith("ticket.")) return "tickets.read";
  if (event.startsWith("campaign.")) return "campaigns.read";
  return null;
}
