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
import type { AuthenticatedUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RequireAnyPermission, RequirePermissions } from "../auth/permissions.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";

import { ConfirmDeletionDto } from "../common/deletion-impact";
import { CreateTagDto } from "./dto/create-tag.dto";
import { UpdateTagDto } from "./dto/update-tag.dto";
import { DirectoryTagsService } from "./directory-tags.service";
@Controller("")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class DirectoryTagsController {
  constructor(@Inject(DirectoryTagsService) private readonly service: DirectoryTagsService) {}
  @Get("tags")
  @RequireAnyPermission("chat.tags.read", "contacts.update")
  async list(
    @CurrentUser() current: AuthenticatedUser,
    @Query("scope") scope?: "catalog" | "active",
  ) {
    return this.service.list(current, scope);
  }
  @Post("tags")
  @RequirePermissions("chat.tags.create")
  async create(
    @Body(strictDto(CreateTagDto)) dto: CreateTagDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.service.create(dto, current);
  }
  @Patch("tags/:id")
  @RequirePermissions("chat.tags.update")
  async update(
    @Param("id") id: string,
    @Body(strictDto(UpdateTagDto)) dto: UpdateTagDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.service.update(id, dto, current);
  }
  @Delete("tags/:id")
  @RequirePermissions("chat.tags.delete")
  async archive(
    @Param("id") id: string,
    @Body(strictDto(ConfirmDeletionDto)) dto: ConfirmDeletionDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.service.archive(id, dto, current);
  }
  @Get("tags/:id/deletion-preview")
  @RequirePermissions("chat.tags.delete")
  deletionPreview(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.service.deletionPreview(id, current);
  }
  @Post("contacts/:id/tags/:tagId")
  @RequirePermissions("contacts.update")
  async assign(
    @Param("id") contactId: string,
    @Param("tagId") tagId: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.service.assign(contactId, tagId, current);
  }
  @Delete("contacts/:id/tags/:tagId")
  @RequirePermissions("contacts.update")
  async remove(
    @Param("id") contactId: string,
    @Param("tagId") tagId: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.service.remove(contactId, tagId, current);
  }
}
