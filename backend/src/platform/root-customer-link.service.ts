import { refreshRootClientRegistration } from "./root-client-registration.participant";
import {
  GoneException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { IsUUID, isUUID } from "class-validator";
import { Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import { effectivePermissions } from "../auth/effective-permissions";
import { resolveRootTenantRegistry, ROOT_TENANT_REGISTRY_KEY } from "../auth/root-tenant-registry";
export class LinkRootCustomerDto {
  @IsUUID() customerId!: string;
  @IsUUID() confirmCustomerId!: string;
  @IsUUID() confirmPlatformClientId!: string;
}
export class UnlinkRootCustomerDto {
  @IsUUID() confirmCustomerId!: string;
  @IsUUID() confirmPlatformClientId!: string;
}
@Injectable()
export class RootCustomerLinkService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}
  private async scope(
    tx: Prisma.TransactionClient | PrismaService,
    actor: AuthenticatedUser,
    write = false,
  ) {
    const { tenantId } = await resolveRootTenantRegistry(this.config, tx);
    if (!tenantId)
      throw new ForbiddenException(
        "Configure explicitamente a tenant raiz antes de vincular clientes.",
      );
    const membership = await tx.tenantMembership.findFirst({
      where: {
        tenantId,
        userId: actor.userId,
        status: "ACTIVE",
        user: { status: "ACTIVE" },
        tenant: { status: { in: ["ACTIVE", "TRIAL"] } },
        role: { active: true, key: { not: "customer_portal" } },
      },
      include: { role: { include: { permissions: { select: { permissionId: true } } } } },
    });
    if (!membership)
      throw new ForbiddenException("Vínculo operacional ativo na tenant raiz é necessário.");
    const permissions = effectivePermissions(membership.role);
    if (
      !permissions.includes("contacts.read") ||
      (write && !permissions.includes("contacts.update"))
    )
      throw new ForbiddenException(
        "O perfil operacional da raiz não permite esta ação em Clientes.",
      );
    return tenantId;
  }
  async read(clientId: string, actor: AuthenticatedUser) {
    const tenantId = await this.scope(this.prisma, actor);
    const profile = await this.prisma.customerCommercialProfile.findFirst({
      where: { id: clientId, customerTenantId: tenantId },
      include: {
        customer: {
          select: {
            id: true,
            name: true,
            document: true,
            city: true,
            state: true,
            country: true,
            cityId: true,
            notes: true,
          },
        },
      },
    });
    if (!profile) throw new NotFoundException("Perfil comercial não encontrado.");
    return {
      platformClientId: profile.id,
      tenantId,
      customerId: profile.customerId,
      customer: profile.customer,
    };
  }
  async link(clientId: string, dto: LinkRootCustomerDto, actor: AuthenticatedUser) {
    await this.scope(this.prisma, actor, true);
    throw new GoneException(
      "O cadastro é único em Cadastros → Clientes. Não existe uma segunda ficha para vincular.",
    );
  }
  async unlink(clientId: string, dto: UnlinkRootCustomerDto, actor: AuthenticatedUser) {
    await this.scope(this.prisma, actor, true);
    throw new GoneException(
      "O perfil comercial pertence ao cliente Geral. Cancele a relação comercial sem desvincular sua identidade.",
    );
  }
}
