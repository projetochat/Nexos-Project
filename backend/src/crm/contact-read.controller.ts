import { Controller, Get, Inject, Param, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../auth/permissions.guard";
import { RequirePermissions } from "../auth/permissions.decorator";
import { ContactReadService } from "./contact-read.service";

@Controller("crm")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ContactReadController {
  constructor(@Inject(ContactReadService) private readonly contacts: ContactReadService) {}

  @Get("contacts/options")
  @RequirePermissions("contacts.read")
  contactOptions(@CurrentUser() current: AuthenticatedUser) {
    return this.contacts.contactOptions(current);
  }

  @Get("contacts/:id")
  @RequirePermissions("contacts.read")
  findContact(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.contacts.findContact(id, current);
  }
}
