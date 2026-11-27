import {
  IsIn,
  IsString,
  IsUUID,
  IsInt,
  Min,
  Max,
  MaxLength,
  IsOptional,
  IsBoolean,
  IsNotEmpty,
  IsDateString,
  Matches,
} from "class-validator";
export class FinancialCatalogDto {
  @IsIn(["CATEGORY", "COST_CENTER", "PAYMENT_METHOD"]) kind!: string;
  @IsString() @MaxLength(100) name!: string;
  @IsOptional() @IsIn(["RECEIPT", "EXPENSE"]) nature?: string;
}
export class FinancialEntryDto {
  @IsString() @IsNotEmpty() @MaxLength(100) documentNumber!: string;
  @IsUUID() requestId!: string;
  @IsIn(["RECEIPT", "EXPENSE"]) nature!: string;
  @IsUUID() customerId!: string;
  @IsUUID() categoryId!: string;
  @IsUUID() costCenterId!: string;
  @IsUUID() paymentMethodId!: string;
  @IsOptional() @IsUUID() subscriptionId?: string;
  @IsDateString() issuedAt!: string;
  @IsDateString() dueAt!: string;
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) competence!: string;
  @IsBoolean() recurring!: boolean;
  @IsInt() @Min(1) @Max(2000000000) subtotalCents!: number;
  @IsInt() @Min(0) @Max(2000000000) discountCents!: number;
  @IsInt() @Min(0) @Max(2000000000) interestCents!: number;
  @IsInt() @Min(0) @Max(2000000000) fineCents!: number;
  @IsIn(["OPEN", "PAID", "VOID", "RELEASED"]) status!: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @IsOptional() @IsInt() @Min(1) revision?: number;
}
export class FinancialAttachmentDto {
  @IsString() @MaxLength(180) name!: string;
  @IsIn(["application/pdf", "image/png", "image/jpeg", "image/webp"]) mimeType!: string;
  @IsString() @MaxLength(13981016) base64!: string;
}
