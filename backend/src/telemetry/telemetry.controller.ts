import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
  StreamableFile,
  Header,
  Delete,
} from "@nestjs/common";
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsObject,
  IsUUID,
  MaxLength,
  Min,
  IsNotEmpty,
} from "class-validator";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../auth/permissions.guard";
import { RequirePermissions, RequireAnyPermission } from "../auth/permissions.decorator";
import { TenantFeatureGuard } from "../platform/tenant-feature.guard";
import { RequireTenantFeature } from "../platform/tenant-feature.decorator";
import { strictDto } from "../common/dto-validation";
import { TelemetryCatalog, type ResourceKind } from "./telemetry-catalog";
import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { TelemetryService, type TelemetryQuery } from "./telemetry.service";
import { GetrakIntegrationService } from "./getrak-integration.service";
import { SsxIntegrationService } from "./ssx-integration.service";
class ResourceDto {
  @IsInt() @Min(0) revision!: number;
  @IsOptional() @IsIn(["delete"]) action?: "delete";
  @IsObject() data!: Record<string, unknown>;
}
class DashboardDto {
  @IsInt() @Min(0) revision!: number;
  @IsOptional() components!: unknown;
}
class RecordDto {
  @IsUUID() integrationId!: string;
  @IsOptional() @IsString() @MaxLength(191) vehicleExternalId?: string;
  @IsOptional() @IsUUID() vehicleId?: string;
  @IsString() @MaxLength(191) code!: string;
  @IsString() @MaxLength(40) occurredAt!: string;
  @IsUUID() externalId!: string;
}
class VersionDto {
  @IsInt() @Min(1) version!: number;
}
class GetrakCredentialsDto {
  @IsString() @IsNotEmpty() @MaxLength(1024) centralToken!: string;
  @IsString() @IsNotEmpty() @MaxLength(1024) username!: string;
  @IsString() @IsNotEmpty() @MaxLength(1024) central!: string;
  @IsString() @IsNotEmpty() @MaxLength(1024) password!: string;
}
class GetrakProbeDto {
  @IsOptional() @IsString() @MaxLength(191) clientId?: string;
  @IsOptional() @IsString() @MaxLength(191) vehicleId?: string;
}
class SsxCredentialsDto {
  @IsString() @IsNotEmpty() @MaxLength(1024) username!: string;
  @IsString() @IsNotEmpty() @MaxLength(1024) password!: string;
  @IsOptional() @IsString() @MaxLength(1024) hashCentral?: string;
  @IsString() @IsNotEmpty() @MaxLength(1024) hashAuth!: string;
  @IsOptional() @IsString() @MaxLength(191) clientIntegrationCodeBus?: string;
}
class AssignDto extends VersionDto {
  @IsString() @MaxLength(191) membershipId!: string;
}
class NoteDto extends VersionDto {
  @IsString() @MaxLength(2000) text!: string;
}
class StatusDto extends VersionDto {
  @IsIn(["in_treatment", "awaiting_customer", "completed"]) status!:
    | "in_treatment"
    | "awaiting_customer"
    | "completed";
  @IsOptional() @IsString() @MaxLength(2000) reason?: string;
}
@Controller("telemetry")
@RequireTenantFeature("telemetry")
@UseGuards(JwtAuthGuard, PermissionsGuard, TenantFeatureGuard)
export class TelemetryController {
  constructor(
    @Inject(TelemetryService) private readonly telemetry: TelemetryService,
    @Inject(TelemetryCatalog) private readonly catalog: TelemetryCatalog,
    @Inject(GetrakIntegrationService) private readonly getrak: GetrakIntegrationService,
    @Inject(SsxIntegrationService) private readonly ssx: SsxIntegrationService,
  ) {}
  private kind(value: string): ResourceKind {
    if (!["integrations", "vehicles", "rules"].includes(value))
      throw new BadRequestException("Cadastro inválido.");
    return value as ResourceKind;
  }

  @Put("integrations/:id/credentials")
  @RequirePermissions("telemetry.settings.configure")
  saveGetrakCredentials(
    @Param("id") id: string,
    @Body(strictDto(GetrakCredentialsDto)) body: GetrakCredentialsDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.getrak.saveCredentials(id, body, c);
  }

  @Delete("integrations/:id/credentials")
  @RequirePermissions("telemetry.settings.configure")
  removeGetrakCredentials(@Param("id") id: string, @CurrentUser() c: AuthenticatedUser) {
    return this.getrak.removeCredentials(id, c);
  }

  @Post("integrations/:id/test")
  @RequirePermissions("telemetry.settings.configure")
  testGetrakConnection(
    @Param("id") id: string,
    @Body(strictDto(GetrakProbeDto)) body: GetrakProbeDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.getrak.testConnection(id, body, c);
  }

  @Post("integrations/:id/receiving/start")
  @RequirePermissions("telemetry.settings.configure")
  startGetrakReceiving(@Param("id") id: string, @CurrentUser() c: AuthenticatedUser) {
    return this.getrak.startReceiving(id, c);
  }

  @Post("integrations/:id/receiving/stop")
  @RequirePermissions("telemetry.settings.configure")
  stopGetrakReceiving(@Param("id") id: string, @CurrentUser() c: AuthenticatedUser) {
    return this.getrak.stopReceiving(id, c);
  }

  @Put("integrations/:id/ssx-credentials")
  @RequirePermissions("telemetry.settings.configure")
  saveSsxCredentials(
    @Param("id") id: string,
    @Body(strictDto(SsxCredentialsDto)) body: SsxCredentialsDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.ssx.saveCredentials(id, body, c);
  }

  @Delete("integrations/:id/ssx-credentials")
  @RequirePermissions("telemetry.settings.configure")
  removeSsxCredentials(@Param("id") id: string, @CurrentUser() c: AuthenticatedUser) {
    return this.ssx.removeCredentials(id, c);
  }

  @Post("integrations/:id/ssx-test")
  @RequirePermissions("telemetry.settings.configure")
  testSsxConnection(@Param("id") id: string, @CurrentUser() c: AuthenticatedUser) {
    return this.ssx.testConnection(id, undefined, c);
  }

  @Post("integrations/:id/ssx-receiving/start")
  @RequirePermissions("telemetry.settings.configure")
  startSsxReceiving(@Param("id") id: string, @CurrentUser() c: AuthenticatedUser) {
    return this.ssx.startReceiving(id, c);
  }

  @Post("integrations/:id/ssx-receiving/stop")
  @RequirePermissions("telemetry.settings.configure")
  stopSsxReceiving(@Param("id") id: string, @CurrentUser() c: AuthenticatedUser) {
    return this.ssx.stopReceiving(id, c);
  }

  @Get("lookup/:kind")
  @RequireAnyPermission("telemetry.read", "telemetry.settings.configure")
  lookup(
    @Param("kind") kind: string,
    @Query() q: { search?: string; page?: string; selected?: string; integrationId?: string },
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.catalog.lookup(kind, q, c);
  }
  @Get("references")
  @RequireAnyPermission("telemetry.read", "telemetry.settings.configure")
  references(@CurrentUser() c: AuthenticatedUser, @Query("search") search?: string) {
    return this.catalog.references(c, search);
  }
  private assertResourceAccess(kind: string, current: AuthenticatedUser, write = false) {
    const permission =
      kind === "vehicles"
        ? write
          ? "telemetry.configure"
          : "telemetry.read"
        : "telemetry.settings.configure";
    if (!(current.permissions ?? []).includes(permission))
      throw new ForbiddenException("Sem acesso a esta seção da Telemetria.");
  }
  @Get("resources/:kind")
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  @RequireAnyPermission("telemetry.read", "telemetry.settings.configure")
  resources(
    @Param("kind") kind: string,
    @Query()
    q: {
      search?: string;
      page?: string;
      photo?: string;
      pageSize?: string;
      status?: string;
      category?: string;
      customerId?: string;
      integrationId?: string;
      severity?: string;
      sortBy?: string;
      sortDirection?: string;
    },
    @CurrentUser() c: AuthenticatedUser,
  ) {
    this.assertResourceAccess(kind, c);
    this.assertResourceAccess(this.kind(kind), c);
    if (q.photo !== undefined) {
      if (kind !== "vehicles" || typeof q.photo !== "string")
        throw new BadRequestException("Foto inválida.");
      return this.catalog.vehiclePhoto(q.photo, c).then(
        (bytes) =>
          new StreamableFile(bytes, {
            type: "image/jpeg",
            length: bytes.length,
            disposition: "inline",
          }),
      );
    }
    return this.catalog.list(this.kind(kind), c, q);
  }
  @Post("resources/:kind")
  @RequireAnyPermission("telemetry.configure", "telemetry.settings.configure")
  create(
    @Param("kind") kind: string,
    @Body(strictDto(ResourceDto)) body: ResourceDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    this.assertResourceAccess(kind, c, true);
    this.assertResourceAccess(this.kind(kind), c, true);
    if (body.action) throw new BadRequestException("Ação inválida para criação.");
    return this.catalog.save(this.kind(kind), null, body.revision, body.data, c);
  }
  @Put("resources/:kind/:id")
  @RequireAnyPermission("telemetry.configure", "telemetry.settings.configure")
  save(
    @Param("kind") kind: string,
    @Param("id") id: string,
    @Body(strictDto(ResourceDto)) body: ResourceDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    this.assertResourceAccess(kind, c, true);
    this.assertResourceAccess(this.kind(kind), c, true);
    if (body.action === "delete") {
      if (kind !== "vehicles")
        throw new BadRequestException("Exclusão indisponível para este cadastro.");
      return this.catalog.deleteVehicle(id, body.revision, c);
    }
    return this.catalog.save(this.kind(kind), id, body.revision, body.data, c);
  }
  @Get("dashboard") @RequirePermissions("telemetry.dashboard.read") dashboard(
    @Query() q: TelemetryQuery,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.telemetry.dashboard(q, c);
  }
  @Get("dashboard/configuration") @RequirePermissions("telemetry.dashboard.read") configuration(
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.catalog.configuration(c);
  }
  @Put("dashboard/configuration")
  @RequirePermissions("telemetry.dashboard.configure")
  configureDashboard(
    @Body(strictDto(DashboardDto)) body: DashboardDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.catalog.saveConfiguration(c, body.revision, body.components);
  }
  @Post("occurrences") @RequirePermissions("telemetry.ingest") record(
    @Body(strictDto(RecordDto)) body: RecordDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.telemetry.record(body, c);
  }
  @Get("occurrences") @RequirePermissions("telemetry.read") list(
    @Query() q: TelemetryQuery,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.telemetry.list(q, c);
  }
  @Get("occurrences/:id") @RequirePermissions("telemetry.read") detail(
    @Param("id") id: string,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.telemetry.detail(id, c);
  }
  @Post("occurrences/:id/claim") @RequirePermissions("telemetry.treat") claim(
    @Param("id") id: string,
    @Body(strictDto(VersionDto)) v: VersionDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.telemetry.apply(id, v.version, { kind: "claim" }, c);
  }
  @Post("occurrences/:id/assign") @RequirePermissions("telemetry.treat") assign(
    @Param("id") id: string,
    @Body(strictDto(AssignDto)) v: AssignDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.telemetry.apply(id, v.version, { kind: "assign", membershipId: v.membershipId }, c);
  }
  @Post("occurrences/:id/notes") @RequirePermissions("telemetry.treat") note(
    @Param("id") id: string,
    @Body(strictDto(NoteDto)) v: NoteDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.telemetry.apply(id, v.version, { kind: "note", text: v.text }, c);
  }
  @Post("occurrences/:id/status") @RequirePermissions("telemetry.treat") status(
    @Param("id") id: string,
    @Body(strictDto(StatusDto)) v: StatusDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.telemetry.apply(
      id,
      v.version,
      { kind: "status", status: v.status, reason: v.reason },
      c,
    );
  }
}
