import { Type, Transform } from "class-transformer";
import {
  Equals,
  IsDefined,
  IsByteLength,
  IsEmail,
  IsIn,
  IsInt,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import { SaveControlEntitlementsDto } from "./control-entitlements.service";
export class ControlTenantQueryDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize = 25;
}
export class ControlInitialAdminDto {
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @MinLength(1) @MaxLength(150) name!: string;
  @IsString() @MinLength(8) @IsByteLength(8, 72) password!: string;
}
export class InitialControlEntitlementsDto extends SaveControlEntitlementsDto {
  @IsIn(["legacy"]) mode = "legacy" as const;
  @Equals(0) expectedRevision = 0;
}
export class CreateControlTenantDto {
  @IsString() @MinLength(1) @MaxLength(150) name!: string;
  @Transform(({ value }) => (typeof value === "string" ? value.toLowerCase() : value))
  @Matches(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/)
  slug!: string;
  @IsIn(["TRIAL", "ACTIVE"]) initialStatus: "TRIAL" | "ACTIVE" = "TRIAL";
  @IsString() @MaxLength(100) timezone = "America/Sao_Paulo";
  @IsString() @MaxLength(40) locale = "pt-BR";
  @IsDefined() @ValidateNested() @Type(() => ControlInitialAdminDto) admin!: ControlInitialAdminDto;
  @IsDefined()
  @ValidateNested()
  @Type(() => InitialControlEntitlementsDto)
  entitlements!: InitialControlEntitlementsDto;
}
export class TransitionControlTenantDto {
  @IsIn(["TRIAL", "ACTIVE", "PAST_DUE", "SUSPENDED", "TERMINATED", "PROVISIONING"])
  expectedStatus!: string;
  @IsIn(["ACTIVE", "SUSPENDED", "TERMINATED"]) status!: "ACTIVE" | "SUSPENDED" | "TERMINATED";
  @IsString() @MinLength(3) @MaxLength(500) reason!: string;
  @IsString() @MaxLength(63) confirmSlug!: string;
}
export class ControlTenantStatusCommandDto {
  @IsIn(["TRIAL", "ACTIVE", "PAST_DUE", "SUSPENDED", "TERMINATED", "PROVISIONING"])
  expectedStatus!: string;
  @IsString() @MinLength(3) @MaxLength(500) reason!: string;
  @IsString() @MaxLength(63) confirmSlug!: string;
}
