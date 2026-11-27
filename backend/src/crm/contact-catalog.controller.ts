import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../auth/permissions.guard";
import { RequireAnyPermission, RequirePermissions } from "../auth/permissions.decorator";
import { ConfirmDeletionDto } from "../common/deletion-impact";
import {
  ContactCatalogDto,
  ContactCustomFieldDto,
  ReorderContactCustomFieldsDto,
} from "./dto/contact-catalog.dto";
import { ContactCatalogService } from "./contact-catalog.service";
@Controller("crm")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ContactCatalogController {
  constructor(
    @Inject(ContactCatalogService) private readonly contactCatalogs: ContactCatalogService,
  ) {}
  @Get("contact-custom-fields/creation-access")
  @RequireAnyPermission("settings.manage", "contacts.additional_fields.read")
  customFieldCreationAccess(@CurrentUser() current: AuthenticatedUser) {
    return this.contactCatalogs.customFieldCreationAccess(current);
  }

  @Get("contact-custom-fields")
  @RequireAnyPermission("settings.manage", "contacts.additional_fields.read")
  async listContactCustomFields(
    @CurrentUser() current: AuthenticatedUser,
    @Query("table") table?: "CONTACTS" | "CUSTOMERS" | "ALL",
  ) {
    return this.contactCatalogs.listContactCustomFields(current, table);
  }
  @Post("contact-custom-fields")
  @RequirePermissions("settings.manage")
  async createContactCustomField(
    @Body() dto: ContactCustomFieldDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.contactCatalogs.createContactCustomField(dto, current);
  }
  @Patch("contact-custom-fields/reorder")
  @RequirePermissions("settings.manage")
  async reorderContactCustomFields(
    @Body() dto: ReorderContactCustomFieldsDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.contactCatalogs.reorderContactCustomFields(dto, current);
  }
  @Patch("contact-custom-fields/:id")
  @RequirePermissions("settings.manage")
  async updateContactCustomField(
    @Param("id") id: string,
    @Body() dto: ContactCustomFieldDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.contactCatalogs.updateContactCustomField(id, dto, current);
  }
  @Delete("contact-custom-fields/:id")
  @RequirePermissions("settings.manage")
  async deleteContactCustomField(
    @Param("id") id: string,
    @Body() dto: ConfirmDeletionDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.contactCatalogs.deleteContactCustomField(id, dto, current);
  }
  @Get("contact-custom-fields/:id/deletion-preview")
  @RequirePermissions("settings.manage")
  customFieldDeletionPreview(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.contactCatalogs.customFieldDeletionPreview(id, current);
  }
  @Get("contact-departments")
  @RequirePermissions("contacts.read")
  async listContactDepartments(@CurrentUser() current: AuthenticatedUser) {
    return this.contactCatalogs.listContactDepartments(current);
  }
  @Post("contact-departments")
  @RequirePermissions("contacts.create")
  async createContactDepartment(
    @Body() dto: ContactCatalogDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.contactCatalogs.createContactDepartment(dto, current);
  }
  @Patch("contact-departments/:id")
  @RequirePermissions("contacts.update")
  async updateContactDepartment(
    @Param("id") id: string,
    @Body() dto: ContactCatalogDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.contactCatalogs.updateContactDepartment(id, dto, current);
  }
  @Delete("contact-departments/:id")
  @RequirePermissions("contacts.delete")
  async deleteContactDepartment(
    @Param("id") id: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.contactCatalogs.deleteContactDepartment(id, current);
  }
  @Get("contact-profiles")
  @RequirePermissions("contacts.read")
  async listContactProfiles(@CurrentUser() current: AuthenticatedUser) {
    return this.contactCatalogs.listContactProfiles(current);
  }
  @Post("contact-profiles")
  @RequirePermissions("contacts.create")
  async createContactProfile(
    @Body() dto: ContactCatalogDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.contactCatalogs.createContactProfile(dto, current);
  }
  @Patch("contact-profiles/:id")
  @RequirePermissions("contacts.update")
  async updateContactProfile(
    @Param("id") id: string,
    @Body() dto: ContactCatalogDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.contactCatalogs.updateContactProfile(id, dto, current);
  }
  @Delete("contact-profiles/:id")
  @RequirePermissions("contacts.delete")
  async deleteContactProfile(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.contactCatalogs.deleteContactProfile(id, current);
  }
}
