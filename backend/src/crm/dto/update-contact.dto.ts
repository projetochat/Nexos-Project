import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";
import { UpdateContactRoutingDto } from "./update-contact-routing.dto";
import { CONTACT_COMPANY_ROLES, CUSTOMER_ACCESS_PROFILES } from "./create-contact.dto";

export class UpdateContactDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateContactRoutingDto)
  routing?: UpdateContactRoutingDto;
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsString()
  @Length(2, 120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  avatarUrl?: string | null;

  @IsOptional()
  @IsUUID()
  customerId?: string | null;

  @IsOptional()
  @IsUUID()
  customerBranchId?: string | null;

  @IsOptional()
  @IsUUID()
  customerDepartmentId?: string | null;

  @IsOptional()
  @IsIn(CUSTOMER_ACCESS_PROFILES)
  customerAccessProfile?: (typeof CUSTOMER_ACCESS_PROFILES)[number] | null;

  @IsOptional()
  @IsUUID()
  departmentId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  contactDepartmentId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  contactProfileId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  departmentName?: string;

  @IsOptional()
  @IsIn(CONTACT_COMPANY_ROLES)
  companyRole?: (typeof CONTACT_COMPANY_ROLES)[number] | null;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  instance?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  instanceIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID(undefined, { each: true })
  tagIds?: string[];

  @IsOptional()
  @IsObject()
  customFields?: Record<string, string | number | boolean | null>;
}
