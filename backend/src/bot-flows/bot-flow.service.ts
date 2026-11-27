import { departmentForConnectionAccess } from "../auth/connection-access";
import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { validateBotFlowGraph, type BotFlowGraph } from "./bot-flow-policy";

type FlowRow = {
  id: string;
  name: string;
  revision: number;
  graph: BotFlowGraph;
  createdAt: Date;
  updatedAt: Date;
};
@Injectable()
export class BotFlowService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(PlanEntitlementService) private readonly entitlements: PlanEntitlementService,
  ) {}
  private async context(current: AuthenticatedUser) {
    if (
      !current.tenantId ||
      current.portalAccessId ||
      current.impersonationSessionId ||
      (current.surface && current.surface !== "tenant")
    )
      throw new ForbiddenException("Sessão sem acesso aos fluxos.");
    if (process.env.TRIXUS_BOT_FLOWS_ENABLED !== "true")
      throw new ServiceUnavailableException(
        "O editor de fluxos ainda não está disponível neste ambiente.",
      );
    await this.entitlements.assertFeature(current.tenantId, "chat");
  }
  private async actor(
    tx: Prisma.TransactionClient,
    current: AuthenticatedUser,
    permission: string,
  ) {
    await tx.$queryRaw(Prisma.sql`SELECT id FROM tenants WHERE id=${current.tenantId} FOR UPDATE`);
    const actors = await tx.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`SELECT m.id FROM tenant_memberships m JOIN users u ON u.id=m."userId" JOIN roles r ON r.id=m."roleId" AND r."tenantId"=m."tenantId" WHERE m."tenantId"=${current.tenantId} AND m.id=${current.membershipId} AND m."userId"=${current.userId} AND m.status='ACTIVE' AND u.status='ACTIVE' AND r.active=true AND (r.key='tenant_admin' OR EXISTS(SELECT 1 FROM role_permissions rp WHERE rp."roleId"=r.id AND rp."permissionId"=${permission})) FOR SHARE OF m,u,r`,
    );
    if (!actors.length) throw new ForbiddenException("Seu perfil não permite esta alteração.");
  }
  private audit(
    tx: Prisma.TransactionClient,
    current: AuthenticatedUser,
    id: string,
    action: string,
    revision: number,
  ) {
    return tx.$executeRaw(
      Prisma.sql`INSERT INTO trixus_chat_bot.audit(tenant_id,id,flow_id,actor_membership_id,action,revision)VALUES(${current.tenantId},${randomUUID()},${id},${current.membershipId},${action},${revision})`,
    );
  }
  async list(current: AuthenticatedUser) {
    await this.context(current);
    const scope =
      current.connectionIds == null
        ? Prisma.empty
        : current.connectionIds.length
          ? Prisma.sql`AND b.connection_id IN (${Prisma.join(current.connectionIds)})`
          : Prisma.sql`AND false`;
    return this.prisma.$queryRaw<FlowRow[]>(
      Prisma.sql`SELECT f.id,f.name,f.revision,f.graph,f.created_at AS "createdAt",f.updated_at AS "updatedAt",COALESCE((SELECT json_agg(json_build_object('connectionId',b.connection_id,'name',c.name)) FROM trixus_chat_bot.bindings b JOIN trixus_chat_bot.releases r ON r.tenant_id=b.tenant_id AND r.id=b.release_id JOIN messaging_connections c ON c."tenantId"=b.tenant_id AND c.id=b.connection_id WHERE b.tenant_id=f.tenant_id AND r.flow_id=f.id AND b.active=true ${scope}),'[]'::json) AS bindings FROM trixus_chat_bot.flows f WHERE f.tenant_id=${current.tenantId} AND f.archived_at IS NULL ORDER BY f.updated_at DESC,f.id`,
    );
  }
  async save(
    current: AuthenticatedUser,
    input: { id?: string; name: string; graph: BotFlowGraph; expectedRevision: number },
  ) {
    await this.context(current);
    const name = input.name?.trim();
    if (
      !name ||
      name.length > 120 ||
      !Number.isSafeInteger(input.expectedRevision) ||
      input.expectedRevision < 0
    )
      throw new BadRequestException("Informe o nome e uma versão válida.");
    // Drafts may be incomplete but must remain bounded JSON graphs.
    const graph = input.graph;
    if (
      !graph ||
      !Array.isArray(graph.nodes) ||
      !Array.isArray(graph.edges) ||
      graph.nodes.length > 100 ||
      graph.edges.length > 200 ||
      JSON.stringify(graph).length > 500000
    )
      throw new BadRequestException("Desenho de fluxo inválido.");
    return this.prisma.$transaction(async (tx) => {
      await this.actor(tx, current, input.id ? "bot_flows.update" : "bot_flows.create");
      const id = input.id ?? randomUUID();
      const [before] = await tx.$queryRaw<FlowRow[]>(
        Prisma.sql`SELECT id,name,revision,graph FROM trixus_chat_bot.flows WHERE tenant_id=${current.tenantId} AND id=${id} AND archived_at IS NULL FOR UPDATE`,
      );
      if (input.id && !before) throw new NotFoundException("Fluxo não encontrado.");
      if ((before?.revision ?? 0) !== input.expectedRevision)
        throw new ConflictException("O fluxo foi alterado. Reabra antes de salvar.");
      const revision = input.expectedRevision + 1;
      await tx.$executeRaw(
        Prisma.sql`INSERT INTO trixus_chat_bot.flows(tenant_id,id,name,revision,graph)VALUES(${current.tenantId},${id},${name},${revision},${JSON.stringify(graph)}::jsonb) ON CONFLICT(tenant_id,id)DO UPDATE SET name=EXCLUDED.name,revision=EXCLUDED.revision,graph=EXCLUDED.graph,updated_at=CURRENT_TIMESTAMP`,
      );
      await this.audit(tx, current, id, before ? "UPDATED" : "CREATED", revision);
      return { id, name, revision, graph };
    });
  }
  async publish(
    current: AuthenticatedUser,
    id: string,
    connectionId: string,
    expectedRevision: number,
  ) {
    await this.context(current);
    return this.prisma.$transaction(async (tx) => {
      await this.actor(tx, current, "bot_flows.update");
      if (current.connectionIds && !current.connectionIds.includes(connectionId))
        throw new ForbiddenException("Instância fora do seu escopo.");
      const connection = await tx.messagingConnection.findFirst({
        where: { tenantId: current.tenantId, id: connectionId, serviceEnabled: true },
        select: { id: true },
      });
      if (!connection)
        throw new BadRequestException("Selecione uma instância disponível da empresa.");
      const [flow] = await tx.$queryRaw<FlowRow[]>(
        Prisma.sql`SELECT id,name,revision,graph FROM trixus_chat_bot.flows WHERE tenant_id=${current.tenantId} AND id=${id} AND archived_at IS NULL FOR UPDATE`,
      );
      if (!flow) throw new NotFoundException("Fluxo não encontrado.");
      if (flow.revision !== expectedRevision)
        throw new ConflictException("O fluxo foi alterado. Reabra antes de publicar.");
      const errors = validateBotFlowGraph(flow.graph);
      if (errors.length) throw new BadRequestException(errors.join(" "));
      for (const node of flow.graph.nodes.filter((node) => node.type === "transfer")) {
        if (current.chatDepartmentIds && !current.chatDepartmentIds.includes(node.departmentId!))
          throw new ForbiddenException("Departamento fora do seu escopo.");
        const department = await tx.department.findFirst({
          where: {
            id: node.departmentId,
            tenantId: current.tenantId,
            active: true,
            ...departmentForConnectionAccess(current, connectionId),
          },
          select: { id: true },
        });
        if (!department) throw new BadRequestException("Revise os departamentos de transferência.");
      }
      await tx.$executeRaw(
        Prisma.sql`INSERT INTO trixus_chat_bot.releases(tenant_id,id,flow_id,revision,graph)VALUES(${current.tenantId},${randomUUID()},${id},${flow.revision},${JSON.stringify(flow.graph)}::jsonb) ON CONFLICT(tenant_id,flow_id,revision)DO NOTHING`,
      );
      const [release] = await tx.$queryRaw<Array<{ id: string }>>(
        Prisma.sql`SELECT id FROM trixus_chat_bot.releases WHERE tenant_id=${current.tenantId} AND flow_id=${id} AND revision=${flow.revision}`,
      );
      const [bound] = await tx.$queryRaw<Array<{ flow_id: string }>>(
        Prisma.sql`SELECT r.flow_id FROM trixus_chat_bot.bindings b JOIN trixus_chat_bot.releases r ON r.tenant_id=b.tenant_id AND r.id=b.release_id WHERE b.tenant_id=${current.tenantId} AND b.connection_id=${connectionId} AND b.active=true FOR UPDATE OF b`,
      );
      if (bound && bound.flow_id !== id)
        throw new ConflictException(
          "A instância já possui um fluxo ativo. Desative-o antes de publicar outro.",
        );
      await tx.$executeRaw(
        Prisma.sql`INSERT INTO trixus_chat_bot.bindings(tenant_id,connection_id,release_id)VALUES(${current.tenantId},${connectionId},${release.id}) ON CONFLICT(tenant_id,connection_id)DO UPDATE SET release_id=EXCLUDED.release_id,active=true,updated_at=CURRENT_TIMESTAMP`,
      );
      await this.audit(tx, current, id, "PUBLISHED", flow.revision);
      return { releaseId: release.id, connectionId };
    });
  }
  async unbind(current: AuthenticatedUser, id: string, connectionId: string) {
    await this.context(current);
    return this.prisma.$transaction(async (tx) => {
      await this.actor(tx, current, "bot_flows.update");
      if (current.connectionIds && !current.connectionIds.includes(connectionId))
        throw new ForbiddenException("Instância fora do seu escopo.");
      await tx.$queryRaw(
        Prisma.sql`SELECT c.id FROM conversations c JOIN trixus_chat_bot.runs run ON run.tenant_id=c."tenantId" AND run.conversation_id=c.id JOIN trixus_chat_bot.releases release ON release.tenant_id=run.tenant_id AND release.id=run.release_id WHERE c."tenantId"=${current.tenantId} AND c."connectionId"=${connectionId} AND release.flow_id=${id} ORDER BY c.id FOR UPDATE OF c`,
      );
      await tx.$executeRaw(
        Prisma.sql`UPDATE trixus_chat_bot.runs run SET status='STOPPED',updated_at=CURRENT_TIMESTAMP FROM trixus_chat_bot.releases release,conversations c WHERE release.tenant_id=run.tenant_id AND release.id=run.release_id AND release.flow_id=${id} AND run.tenant_id=${current.tenantId} AND c."tenantId"=run.tenant_id AND c.id=run.conversation_id AND c."connectionId"=${connectionId} AND run.status<>'STOPPED'`,
      );
      const changed = await tx.$executeRaw(
        Prisma.sql`UPDATE trixus_chat_bot.bindings b SET active=false,updated_at=CURRENT_TIMESTAMP FROM trixus_chat_bot.releases r WHERE b.active=true AND b.tenant_id=${current.tenantId} AND b.connection_id=${connectionId} AND r.tenant_id=b.tenant_id AND r.id=b.release_id AND r.flow_id=${id}`,
      );
      if (changed) await this.audit(tx, current, id, "UNBOUND", 1);
      return { unbound: !!changed };
    });
  }
  async archive(current: AuthenticatedUser, id: string, expectedRevision: number) {
    await this.context(current);
    return this.prisma.$transaction(async (tx) => {
      await this.actor(tx, current, "bot_flows.delete");
      const [flow] = await tx.$queryRaw<FlowRow[]>(
        Prisma.sql`SELECT id,revision FROM trixus_chat_bot.flows WHERE tenant_id=${current.tenantId} AND id=${id} AND archived_at IS NULL FOR UPDATE`,
      );
      if (!flow) throw new NotFoundException("Fluxo não encontrado.");
      if (flow.revision !== expectedRevision)
        throw new ConflictException("O fluxo foi alterado. Reabra antes de excluir.");
      const bound = await tx.$queryRaw<Array<{ connection_id: string }>>(
        Prisma.sql`SELECT b.connection_id FROM trixus_chat_bot.bindings b JOIN trixus_chat_bot.releases r ON r.tenant_id=b.tenant_id AND r.id=b.release_id WHERE b.tenant_id=${current.tenantId} AND b.active=true AND r.flow_id=${id}`,
      );
      if (bound.length)
        throw new ConflictException("Desative o fluxo nas instâncias antes de excluir.");
      await tx.$executeRaw(
        Prisma.sql`UPDATE trixus_chat_bot.flows SET archived_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${current.tenantId} AND id=${id}`,
      );
      await this.audit(tx, current, id, "ARCHIVED", flow.revision);
      return { archived: true };
    });
  }
}
