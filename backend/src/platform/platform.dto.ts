import {
  IsArray,
  IsBoolean,
  IsByteLength,
  IsEmail,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from "class-validator";
import { Type, Transform } from "class-transformer";

export class PlatformListQueryDto {
  @IsOptional()
  @IsString()
  q?: string;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  page?: string | number;

  @IsOptional()
  pageSize?: string | number;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  planId?: string;

  @IsOptional()
  @IsString()
  tenantId?: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  state?: string;

  @IsOptional()
  @IsISO8601()
  createdAt?: string;

  @IsOptional()
  @IsISO8601()
  dateFrom?: string;

  @IsOptional()
  @IsISO8601()
  dateTo?: string;

  @IsOptional()
  @IsString()
  period?: string;
}

export class PlatformDashboardQueryDto {
  @IsOptional() @IsIn(["true"]) includeDrillDown?: "true";
  @IsOptional()
  @IsString()
  clientId?: string;

  @IsOptional()
  @IsString()
  tenantId?: string;

  @IsOptional()
  @IsIn([
    "today",
    "yesterday",
    "week",
    "previous_week",
    "month",
    "previous_month",
    "year",
    "previous_year",
    "7d",
    "30d",
    "custom",
  ])
  period?:
    | "today"
    | "yesterday"
    | "week"
    | "previous_week"
    | "month"
    | "previous_month"
    | "year"
    | "previous_year"
    | "7d"
    | "30d"
    | "custom";

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  start?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  end?: string;
}

export class UpdatePlatformDashboardConfigurationDto {
  @IsObject()
  configuration!: Record<string, unknown>;

  @IsInt()
  @Min(0)
  version!: number;
}

export class CreatePlatformClientDto {
  @IsUUID() customerId!: string;
  @ValidateIf(
    (dto: CreatePlatformClientDto) => dto.status !== "PROSPECTING" || Boolean(dto.responsibleName),
  )
  @IsString()
  @IsNotEmpty()
  responsibleName?: string;
  @ValidateIf(
    (dto: CreatePlatformClientDto) => dto.status !== "PROSPECTING" || Boolean(dto.responsibleEmail),
  )
  @IsEmail()
  responsibleEmail?: string;
  @IsOptional() @IsISO8601() registeredAt?: string;
  @IsOptional()
  @IsIn(["ACTIVE", "SUSPENDED", "CANCELLED", "PROSPECTING"])
  status?: "ACTIVE" | "SUSPENDED" | "CANCELLED" | "PROSPECTING";
}

export class UpdatePlatformClientDto {
  @IsOptional()
  @IsUUID()
  cityId?: string | null;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @ValidateIf(
    (dto: UpdatePlatformClientDto) => dto.document !== undefined && dto.status !== "PROSPECTING",
  )
  @IsString()
  @Matches(/^\d{14}$/)
  document?: string;

  @ValidateIf(
    (dto: UpdatePlatformClientDto) =>
      dto.responsibleName !== undefined &&
      (dto.status !== "PROSPECTING" ||
        (typeof dto.responsibleName === "string" && Boolean(dto.responsibleName.trim()))),
  )
  @IsString()
  @IsNotEmpty()
  responsibleName?: string;

  @ValidateIf(
    (dto: UpdatePlatformClientDto) =>
      dto.responsibleEmail !== undefined &&
      (dto.status !== "PROSPECTING" ||
        (typeof dto.responsibleEmail === "string" && Boolean(dto.responsibleEmail.trim()))),
  )
  @IsEmail()
  responsibleEmail?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  city?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  state?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  country?: string;

  @IsOptional()
  @IsISO8601()
  registeredAt?: string;

  @IsOptional()
  @IsIn(["ACTIVE", "SUSPENDED", "CANCELLED", "PROSPECTING"])
  status?: "ACTIVE" | "SUSPENDED" | "CANCELLED" | "PROSPECTING";

  @IsOptional()
  @IsString()
  notes?: string;
}

export class InitialAdminDto {
  @IsEmail()
  email!: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsString()
  @IsNotEmpty()
  @IsByteLength(1, 72, { message: "A senha deve possuir no máximo 72 bytes." })
  password!: string;
}

export class CreateTenantDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsString()
  @Transform(({ value }) => (typeof value === "string" ? value.toLowerCase() : value))
  @Matches(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/)
  slug!: string;

  @IsOptional()
  @IsString()
  timezone?: string;

  @IsOptional()
  @IsString()
  locale?: string;

  @IsString()
  @IsNotEmpty()
  planId!: string;

  @IsOptional()
  @IsIn(["TRIAL", "ACTIVE"])
  initialStatus?: "TRIAL" | "ACTIVE";

  @IsOptional()
  @ValidateNested()
  @Type(() => InitialAdminDto)
  admin?: InitialAdminDto;

  @IsOptional()
  @IsString()
  responsibleName?: string;

  @IsOptional()
  @IsEmail()
  responsibleEmail?: string;

  @IsOptional()
  @IsString()
  responsiblePhone?: string;

  @IsOptional()
  @IsString()
  responsibleTitle?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxUsers?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxConnections?: number;
}

export class UpdateTenantDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  legalName?: string;

  @IsOptional()
  @IsString()
  displayName?: string;

  @IsOptional()
  @IsEmail()
  billingEmail?: string;

  @IsOptional()
  @IsEmail()
  technicalEmail?: string;

  @IsOptional()
  @IsString()
  responsibleName?: string;

  @IsOptional()
  @IsEmail()
  responsibleEmail?: string;

  @IsOptional()
  @IsString()
  responsiblePhone?: string;

  @IsOptional()
  @IsString()
  responsibleTitle?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxUsers?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxConnections?: number;
}

export class TenantModulesConfigurationDto {
  @IsOptional()
  @IsBoolean()
  telemetry?: boolean;
  @IsOptional()
  @IsBoolean()
  chat?: boolean;

  @IsOptional()
  @IsBoolean()
  campaigns?: boolean;

  @IsOptional()
  @IsBoolean()
  tickets?: boolean;
}

export class TenantLimitsConfigurationDto {
  @IsOptional()
  @ValidateIf((_dto, value) => value !== null)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxUsers?: number | null;

  @IsOptional()
  @ValidateIf((_dto, value) => value !== null)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxDepartments?: number | null;

  @IsOptional()
  @ValidateIf((_dto, value) => value !== null)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxConnections?: number | null;

  @IsOptional()
  @ValidateIf((_dto, value) => value !== null)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxCampaigns?: number | null;

  @IsOptional()
  @ValidateIf((_dto, value) => value !== null)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxContacts?: number | null;

  @IsOptional()
  @ValidateIf((_dto, value) => value !== null)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxCampaignRecipients?: number | null;

  @IsOptional()
  @ValidateIf((_dto, value) => value !== null)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxStorageBytes?: number | null;
}

export class UpdateTenantConfigurationDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => TenantModulesConfigurationDto)
  modules?: TenantModulesConfigurationDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => TenantLimitsConfigurationDto)
  limits?: TenantLimitsConfigurationDto;
}

export class UpdateTenantAdministratorCredentialsDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  responsibleName!: string;

  @IsEmail()
  @MaxLength(254)
  responsibleEmail!: string;

  @IsOptional()
  @IsString()
  @MinLength(6)
  @MaxLength(72)
  @IsByteLength(0, 72, { message: "A senha deve possuir no máximo 72 bytes." })
  newPassword?: string;
}

export class ChangePlatformPasswordDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(72)
  @IsByteLength(0, 72, { message: "A senha atual deve possuir no máximo 72 bytes." })
  currentPassword!: string;

  @IsString()
  @MinLength(6)
  @MaxLength(72)
  @IsByteLength(0, 72, { message: "A nova senha deve possuir no máximo 72 bytes." })
  newPassword!: string;

  @IsString()
  @MinLength(6)
  @MaxLength(72)
  @IsByteLength(0, 72, { message: "A confirmação deve possuir no máximo 72 bytes." })
  confirmPassword!: string;
}

export class UpdatePlatformSettingsDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  defaultTrialDays!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(366)
  defaultSubscriptionPeriodDays!: number;

  @IsString()
  @Matches(/^[A-Z]{3}$/)
  defaultCurrency!: string;
}

export class ReasonDto {
  @IsString()
  @IsNotEmpty()
  reason!: string;
}

export class TerminateTenantDto extends ReasonDto {
  @IsString()
  @IsNotEmpty()
  confirmSlug!: string;
}

export class PlanCompositionItemDto {
  @IsUUID() itemId!: string;
  @IsInt() @Min(0) @Max(1000000) quantity!: number;
  @IsInt() @Min(0) @Max(2147483647) referencePriceCents!: number;
}
export class PlanCompositionProductDto {
  @IsUUID() productId!: string;
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PlanCompositionItemDto)
  items!: PlanCompositionItemDto[];
}
export class CreatePlanDto {
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PlanCompositionProductDto)
  composition?: PlanCompositionProductDto[];
  @IsOptional() @IsISO8601() effectiveAt?: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsIn(["ACTIVE", "SUSPENDED", "INACTIVE"])
  status?: "ACTIVE" | "SUSPENDED" | "INACTIVE";

  @IsOptional()
  @IsIn(["MONTHLY", "YEARLY", "MANUAL"])
  billingPeriod?: "MONTHLY" | "YEARLY" | "MANUAL";

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  priceCents?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(90)
  trialDays?: number;

  @IsObject()
  features!: Record<string, unknown>;

  @IsObject()
  limits!: Record<string, unknown>;
}

export class UpdatePlanDto {
  @IsOptional() @IsInt() @Min(0) priceCents?: number;
  @IsOptional() @IsIn(["MONTHLY", "YEARLY", "MANUAL"]) billingPeriod?:
    | "MONTHLY"
    | "YEARLY"
    | "MANUAL";
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PlanCompositionProductDto)
  composition?: PlanCompositionProductDto[];
  @IsOptional() @IsISO8601() effectiveAt?: string;

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsIn(["ACTIVE", "SUSPENDED", "INACTIVE"])
  status?: "ACTIVE" | "SUSPENDED" | "INACTIVE";

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(90)
  trialDays?: number;

  @IsOptional()
  @IsObject()
  features?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  limits?: Record<string, unknown>;
}

export class CreateSubscriptionDto {
  @IsString()
  planId!: string;

  @IsOptional()
  @IsISO8601()
  currentPeriodEnd?: string;

  @IsOptional()
  @IsISO8601()
  startsAt?: string;

  @IsOptional()
  @IsBoolean()
  indefinite?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  monthlyValueCents?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  discountCents?: number;

  @IsOptional()
  @IsString()
  couponCode?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  reason?: string;
}

export class CreateCustomerSubscriptionDto extends CreateSubscriptionDto {
  @IsOptional() @IsIn(["MONTHLY", "YEARLY"]) billingPeriod?: "MONTHLY" | "YEARLY";
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(63)
  @Transform(({ value }) => (typeof value === "string" ? value.toLowerCase() : value))
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  tenantSlug?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(150) responsibleName?: string;
  @IsOptional() @IsEmail() responsibleEmail?: string;
  @IsUUID() requestId!: string;
}

export class UpdateSubscriptionDto {
  @IsOptional() @IsBoolean() confirmContractChange?: boolean;
  @IsOptional()
  @IsString()
  planId?: string;

  @IsOptional()
  @IsIn(["TRIALING", "ACTIVE", "PAST_DUE", "SUSPENDED", "EXPIRED"])
  status?: "TRIALING" | "ACTIVE" | "PAST_DUE" | "SUSPENDED" | "EXPIRED";

  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  monthlyValueCents?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  discountCents?: number;

  @IsOptional()
  @IsString()
  couponCode?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class CancelSubscriptionDto {
  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @IsBoolean()
  cancelAtPeriodEnd?: boolean;
}

export class CreateInvoiceDto {
  @IsOptional()
  @IsString()
  tenantId?: string;

  @IsString()
  subscriptionId!: string;

  @IsOptional()
  @IsString()
  currency?: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  subtotalCents!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  discountCents?: number;

  @IsISO8601()
  dueAt!: string;

  @IsOptional()
  @IsISO8601()
  referenceDate?: string;

  @IsOptional()
  @IsString()
  reference?: string;

  @IsOptional()
  @IsString()
  couponCode?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  paidCents?: number;

  @IsOptional()
  @IsBoolean()
  released?: boolean;
}

export class InvoiceStatusDto {
  @IsIn(["DRAFT", "OPEN", "PAID", "VOID", "OVERDUE", "RELEASED"])
  status!: "DRAFT" | "OPEN" | "PAID" | "VOID" | "OVERDUE" | "RELEASED";
}

export class UpdateInvoiceDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  subtotalCents?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  discountCents?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  paidCents?: number;

  @IsOptional()
  @IsBoolean()
  released?: boolean;

  @IsOptional()
  @IsISO8601()
  dueAt?: string;

  @IsOptional()
  @IsISO8601()
  referenceDate?: string;

  @IsOptional()
  @IsString()
  reference?: string;

  @IsOptional()
  @IsString()
  couponCode?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class StartImpersonationDto extends ReasonDto {
  @IsString()
  tenantId!: string;

  @IsString()
  membershipId!: string;
}

export class StartImpersonationHandoffDto extends StartImpersonationDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  codeChallenge!: string;
}

export class ExchangeImpersonationHandoffDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  code!: string;

  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43,128}$/)
  codeVerifier!: string;
}
