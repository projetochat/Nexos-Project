import {
  ArrayMaxSize,
  Equals,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import { Type } from "class-transformer";
import type { CompositionInput } from "./commercial-contracts";

export class CommercialQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
  @IsOptional() @IsString() @MaxLength(150) q?: string;
  @IsOptional()
  @IsIn(["ACTIVE", "INACTIVE", "SUSPENDED", "CANCELLED", "OPEN", "PAID", "VOID"])
  status?: string;
}
export class RevisionDto {
  @IsInt() @Min(1) expectedRevision!: number;
}
export class SaveProductDto {
  @IsString() @MinLength(1) @MaxLength(80) code!: string;
  @IsString() @MinLength(1) @MaxLength(150) name!: string;
  @IsString() @MinLength(1) @MaxLength(2000) description!: string;
  @IsOptional() @IsString() @MaxLength(80) icon?: string;
  @IsOptional() @IsIn(["ACTIVE", "INACTIVE", "SUSPENDED"]) status?: string;
  @IsArray() @ArrayMaxSize(50) items!: unknown[];
  @IsOptional() @IsInt() @Min(1) expectedRevision?: number;
}
export class SavePlanDto {
  @IsString() @MinLength(1) @MaxLength(80) code!: string;
  @IsString() @MinLength(1) @MaxLength(150) name!: string;
  @IsIn(["ACTIVE", "INACTIVE"]) status = "ACTIVE";
  @Matches(/^[A-Z]{3}$/) currency = "BRL";
  @IsInt() @Min(0) @Max(2147483647) priceCents!: number;
  @IsArray() @ArrayMaxSize(50) composition!: CompositionInput;
  @IsOptional() @IsInt() @Min(1) expectedRevision?: number;
  @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}
export class SaveContractDto {
  @IsString() @MinLength(1) @MaxLength(80) code!: string;
  @IsUUID() customerId!: string;
  @IsUUID() planId!: string;
  @IsInt() @Min(1) expectedPlanRevision!: number;
  @IsOptional() @IsInt() @Min(0) @Max(2147483647) amountCents?: number;
  @IsOptional() @IsInt() @Min(0) @Max(2147483647) discountCents?: number;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString({ strict: true }) startsAt!: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString({ strict: true }) endsAt?:
    | string
    | null;
  @IsOptional() @IsInt() @Min(1) expectedRevision?: number;
  @IsOptional() @IsBoolean() confirmChange?: boolean;
  @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}
export class CancelCommercialContractDto extends RevisionDto {
  @Equals(true) confirm!: boolean;
  @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}
export class CreateCommercialInvoiceDto {
  @IsUUID() contractId!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString({ strict: true }) dueAt!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString({ strict: true }) referenceAt!: string;
  @IsString() @MinLength(8) @MaxLength(100) idempotencyKey!: string;
  @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}
export class CommercialInvoiceStatusDto extends RevisionDto {
  @IsIn(["PAID", "VOID"]) status!: "PAID" | "VOID";
  @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}
