import { strictDto } from "../common/dto-validation";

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
import { RequireAnyPermission, RequirePermissions } from "../auth/permissions.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";

import { ConfirmDeletionDto } from "../common/deletion-impact";

import { CreateContactDto } from "./dto/create-contact.dto";

import { ListContactsQueryDto } from "./dto/list-contacts-query.dto";

import { PaginationDto } from "./dto/pagination.dto";
import { UpdateContactDto } from "./dto/update-contact.dto";
import { UpdateContactRoutingDto } from "./dto/update-contact-routing.dto";

import {
  ContactManagementService,
  BulkUpdateContactsDto,
  ImportContactsFromAgendaDto,
} from "./contact-management.service";
@Controller("crm")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ContactManagementController {
  constructor(
    @Inject(ContactManagementService) private readonly service: ContactManagementService,
  ) {}
  @Get("contacts/:id/routing")
  @RequirePermissions("contacts.read")
  async routingConfiguration(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.service.routingConfiguration(id, current);
  }
  @Patch("contacts/:id/routing")
  @RequirePermissions("contacts.update")
  async updateRoutingConfiguration(
    @Param("id") id: string,
    @Body(strictDto(UpdateContactRoutingDto)) dto: UpdateContactRoutingDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.service.updateRoutingConfiguration(id, dto, current);
  }
  @Get("customers/:id/contacts")
  @RequirePermissions("contacts.read")
  async listCustomerContacts(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.service.listCustomerContacts(id, current);
  }
  @Get("contacts")
  @RequirePermissions("contacts.read")
  async listContacts(
    @Query(strictDto(ListContactsQueryDto)) query: ListContactsQueryDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.service.listContacts(query, current);
  }
  @Get("group-contact-picker")
  @RequireAnyPermission("contacts.read", "groups.create", "groups.update")
  async listContactsForGroupPicker(
    @Query(strictDto(PaginationDto)) query: PaginationDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.service.listContactsForGroupPicker(query, current);
  }
  @Get("message-contact-picker")
  @RequirePermissions("messages.send")
  async listContactsForMessagePicker(
    @Query(strictDto(ListContactsQueryDto)) query: ListContactsQueryDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.service.listContactsForMessagePicker(query, current);
  }
  @Patch("contacts/bulk")
  @RequirePermissions("contacts.update")
  async bulkUpdateContacts(
    @Body(strictDto(BulkUpdateContactsDto)) dto: BulkUpdateContactsDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.service.bulkUpdateContacts(dto, current);
  }
  @Post("contacts/import/agenda")
  @RequirePermissions("contacts.create")
  async importContactsFromAgenda(
    @Body(strictDto(ImportContactsFromAgendaDto)) dto: ImportContactsFromAgendaDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.service.importContactsFromAgenda(dto, current);
  }
  @Post("contacts/import/agenda/preview")
  @RequirePermissions("contacts.create")
  async previewContactsFromAgenda(
    @Body(strictDto(ImportContactsFromAgendaDto)) dto: ImportContactsFromAgendaDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.service.previewContactsFromAgenda(dto, current);
  }
  @Post("contacts")
  @RequirePermissions("contacts.create")
  async createContact(
    @Body(strictDto(CreateContactDto)) dto: CreateContactDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.service.createContact(dto, current);
  }
  @Patch("contacts/:id")
  @RequirePermissions("contacts.update")
  async updateContact(
    @Param("id") id: string,
    @Body(strictDto(UpdateContactDto)) dto: UpdateContactDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.service.updateContact(id, dto, current);
  }
  @Patch("contacts/:id/customer")
  @RequirePermissions("contacts.update")
  async updateContactCustomer(
    @Param("id") id: string,
    @Body() dto: { customerId?: string | null },
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.service.updateContactCustomer(id, dto, current);
  }
  @Get("contacts/:id/deletion-impact")
  @RequirePermissions("contacts.delete")
  contactDeletionImpact(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.service.contactDeletionImpact(id, current);
  }
  @Delete("contacts/:id")
  @RequirePermissions("contacts.delete")
  deleteContact(
    @Param("id") id: string,
    @Body(strictDto(ConfirmDeletionDto)) dto: ConfirmDeletionDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.service.deleteContact(id, dto, current);
  }
  @Get("tags")
  @RequirePermissions("chat.tags.read")
  async listTags(@CurrentUser() current: AuthenticatedUser) {
    return this.service.listTags(current);
  }
}
