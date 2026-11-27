import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  UseGuards,
  Res,
  Query,
  BadRequestException,
} from "@nestjs/common";
import type { Response } from "express";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PlatformAuthGuard } from "../platform/platform-auth.guard";
import { RequirePlatformPermissions } from "../platform/platform-auth.decorator";
import { FinancialLedgerService } from "./financial-ledger.service";
import {
  FinancialCatalogDto,
  FinancialEntryDto,
  FinancialAttachmentDto,
} from "./financial-ledger.dto";
@Controller("platform/financial-ledger")
@UseGuards(JwtAuthGuard, PlatformAuthGuard)
export class FinancialLedgerController {
  constructor(private readonly service: FinancialLedgerService) {}
  @Get("catalogs") @RequirePlatformPermissions("platform.finance.read") catalogs(
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.service.catalogs(u);
  }
  @Post("catalogs") @RequirePlatformPermissions("platform.finance.update") createCatalog(
    @Body() d: FinancialCatalogDto,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.service.createCatalog(d, u);
  }
  @Patch("catalogs/:id") @RequirePlatformPermissions("platform.finance.update") updateCatalog(
    @Param("id") id: string,
    @Body() d: FinancialCatalogDto,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.service.updateCatalog(id, d, u);
  }
  @Get("customers") @RequirePlatformPermissions("platform.finance.read") customers(
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.service.customers(u);
  }
  @Get("entries") @RequirePlatformPermissions("platform.finance.read") list(
    @CurrentUser() u: AuthenticatedUser,
    @Query("page") raw = "1",
  ) {
    if (!/^[1-9]\d{0,5}$/.test(raw)) throw new BadRequestException("Página inválida.");
    return this.service.list(u, Number(raw));
  }
  @Get("entries/:id") @RequirePlatformPermissions("platform.finance.read") detail(
    @Param("id") id: string,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.service.detail(id, u);
  }
  @Post("entries") @RequirePlatformPermissions("platform.finance.update") create(
    @Body() d: FinancialEntryDto,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.service.save(null, d, u);
  }
  @Patch("entries/:id") @RequirePlatformPermissions("platform.finance.update") update(
    @Param("id") id: string,
    @Body() d: FinancialEntryDto,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.service.save(id, d, u);
  }
  @Patch("invoices/:id")
  @RequirePlatformPermissions("platform.finance.update", "platform.subscriptions.update")
  saveInvoice(
    @Param("id") id: string,
    @Body() d: FinancialEntryDto,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.service.saveInvoice(id, d, u);
  }
  @Post("invoices/:id/attachments")
  @RequirePlatformPermissions("platform.finance.update", "platform.subscriptions.update")
  attachInvoice(
    @Param("id") id: string,
    @Body() d: FinancialAttachmentDto,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.service.attachInvoice(id, d, u);
  }
  @Delete("entries/:id") @RequirePlatformPermissions("platform.finance.update") remove(
    @Param("id") id: string,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.service.remove(id, u);
  }
  @Post("entries/:id/attachments")
  @RequirePlatformPermissions("platform.finance.update")
  attach(
    @Param("id") id: string,
    @Body() d: FinancialAttachmentDto,
    @CurrentUser() u: AuthenticatedUser,
  ) {
    return this.service.attach(id, d, u);
  }
  @Get("entries/:id/attachments/:fileId")
  @RequirePlatformPermissions("platform.finance.read")
  async file(
    @Param("id") id: string,
    @Param("fileId") fileId: string,
    @CurrentUser() u: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const file = await this.service.attachment(id, fileId, u);
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(file.originalName)}`,
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(Buffer.from(file.content));
  }
}
