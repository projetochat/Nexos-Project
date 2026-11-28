import { strictDto } from "../common/dto-validation";
import { RemoveConnectionOperationDto } from "./dto/remove-connection-operation.dto";
import {
  PlanConnectionMigrationDto,
  ApplyConnectionMigrationDto,
} from "./dto/migrate-connection.dto";
import {
  ProductConnectionLicenseService,
  UpdateConnectionProductsDto,
} from "../platform/product-connection-license.service";
import {
  Body,
  BadRequestException,
  ForbiddenException,
  Controller,
  Query,
  Delete,
  Get,
  Header,
  Inject,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import type { AuthenticatedUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RequireAnyPermission, RequirePermissions } from "../auth/permissions.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";
import { CreateEvolutionConnectionDto } from "./dto/create-evolution-connection.dto";
import { UpdateMessagingConnectionDto } from "./dto/update-messaging-connection.dto";
import { MessagingConnectionsService } from "./messaging-connections.service";
import { MessagingHistoryImportKind } from "../generated/prisma";

@Controller("messaging/connections")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class MessagingConnectionsController {
  constructor(
    @Inject(MessagingConnectionsService)
    private readonly connections: MessagingConnectionsService,
    @Inject(ProductConnectionLicenseService)
    private readonly productLicenses: ProductConnectionLicenseService,
  ) {}

  @Get(":id/products")
  @RequirePermissions("connections.read")
  products(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.productLicenses.list(id, current);
  }

  @Patch(":id/products")
  @RequirePermissions("connections.update")
  updateProducts(
    @Param("id") id: string,
    @Body() dto: UpdateConnectionProductsDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.productLicenses.replace(id, dto, current);
  }

  @Get()
  @RequirePermissions("connections.read")
  list(@CurrentUser() current: AuthenticatedUser) {
    return this.connections.list(current);
  }

  @Get("chat-scope")
  @RequireAnyPermission(
    "conversations.read",
    "dashboard.read",
    "history.read",
    "contacts.read",
    "campaigns.read",
    "tickets.read",
  )
  listChatScope(
    @CurrentUser() current: AuthenticatedUser,
    @Query("historical") historical?: string,
  ) {
    return this.connections.listChatScope(
      current,
      historical === "true" && current.permissions?.includes("history.read"),
    );
  }

  @Get("health/evolution")
  @RequirePermissions("connections.read")
  providerHealth() {
    return this.connections.providerHealth();
  }

  @Get(":id/webhook")
  @RequirePermissions("connections.read")
  webhookStatus(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.connections.webhookStatus(id, current);
  }

  @Post(":id/webhook/ensure")
  @RequirePermissions("connections.update")
  ensureWebhook(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.connections.ensureWebhookForConnection(id, current);
  }

  @Get(":id")
  @RequirePermissions("connections.read")
  detail(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.connections.detail(id, current);
  }

  @Get(":id/imports")
  @RequirePermissions("connections.read")
  importStatus(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.connections.importStatus(id, current);
  }

  @Post(":id/imports/retry")
  @RequirePermissions("connections.update")
  retryImport(
    @Param("id") id: string,
    @Body() dto: { kind?: string },
    @CurrentUser() current: AuthenticatedUser,
  ) {
    const kind = dto?.kind?.toUpperCase();
    if (
      kind &&
      kind !== MessagingHistoryImportKind.DIRECT &&
      kind !== MessagingHistoryImportKind.GROUP
    ) {
      throw new BadRequestException("Tipo de importação inválido.");
    }
    return this.connections.retryImport(
      id,
      current,
      kind as MessagingHistoryImportKind | undefined,
    );
  }

  @Post("evolution")
  @RequirePermissions("connections.create")
  createEvolution(
    @Body() dto: CreateEvolutionConnectionDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.connections.createEvolution(dto, current);
  }

  @Patch(":id")
  @RequirePermissions("connections.update")
  update(
    @Param("id") id: string,
    @Body() dto: UpdateMessagingConnectionDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.connections.update(id, dto, current);
  }

  @Post(":id/profile-picture")
  @RequirePermissions("connections.update")
  updateProfilePicture(
    @Param("id") id: string,
    @Body() dto: { imageDataUrl?: string },
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.connections.updateProfilePicture(id, dto.imageDataUrl, current);
  }

  @Post(":id/profile-picture/refresh")
  @RequirePermissions("connections.read")
  refreshProfilePicture(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.connections.refreshProfilePicture(id, current);
  }

  @Delete(":id/profile-picture")
  @RequirePermissions("connections.update")
  removeProfilePicture(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.connections.removeProfilePicture(id, current);
  }

  @Get(":id/status")
  @RequirePermissions("connections.read")
  status(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.connections.status(id, current);
  }

  @Get(":id/qr")
  @Header("Cache-Control", "no-store, no-cache, private, max-age=0")
  @Header("Pragma", "no-cache")
  @RequirePermissions("connections.update")
  qrCode(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.connections.qrCode(id, current);
  }

  @Get(":id/qr/current")
  @Header("Cache-Control", "no-store, no-cache, private, max-age=0")
  @Header("Pragma", "no-cache")
  @RequirePermissions("connections.update")
  qrCodeStatus(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.connections.qrCodeStatus(id, current);
  }

  @Patch(":id/logout")
  @RequirePermissions("connections.delete")
  logout(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.connections.logout(id, current);
  }

  @Post(":id/migration/preview")
  @RequirePermissions("connections.update")
  previewMigration(
    @Param("id") id: string,
    @Body() dto: PlanConnectionMigrationDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.connections.previewMigration(id, dto.destinationId, current);
  }

  @Post(":id/migration")
  @RequirePermissions("connections.update")
  migrate(
    @Param("id") id: string,
    @Body() dto: ApplyConnectionMigrationDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    if (dto.deleteSource && !current.permissions?.includes("connections.delete")) {
      throw new ForbiddenException("Seu perfil não permite excluir instâncias.");
    }
    return this.connections.applyMigration(id, dto.token, current, dto.deleteSource === true);
  }

  @Get(":id/removal-summary")
  @RequirePermissions("connections.delete")
  removalSummary(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.connections.removalSummary(id, current);
  }
  @Get(":id/removal-operation")
  @RequirePermissions("connections.delete")
  pendingRemovalOperation(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.connections.pendingRemovalOperation(id, current);
  }
  @Post(":id/removal-operation")
  @RequirePermissions("connections.delete")
  removalOperationStart(
    @Param("id") id: string,
    @Body(strictDto(RemoveConnectionOperationDto)) input: RemoveConnectionOperationDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.connections.startRemovalOperation(id, input, current);
  }
  @Get("removal-operations/:operationId")
  @RequirePermissions("connections.delete")
  removalOperationStatus(
    @Param("operationId") id: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.connections.removalOperation(id, current);
  }

  @Delete(":id")
  @RequirePermissions("connections.delete")
  remove(
    @Param("id") id: string,
    @Body() dto: { confirmation?: string } | undefined,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    if (dto?.confirmation !== "REMOVER") {
      throw new BadRequestException('Digite "REMOVER" para confirmar.');
    }
    return this.connections.remove(id, current);
  }
}
