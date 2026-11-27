import {
  IsIn,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  IsBoolean,
  IsArray,
  ArrayMaxSize,
  IsUUID,
} from "class-validator";
export class ContactCatalogDto {
  @IsOptional()
  @IsString()
  @Length(2, 120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  description?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(24)
  color?: string;
}
export class ContactCustomFieldDto {
  @IsOptional()
  @IsIn(["CONTACTS", "CUSTOMERS"])
  table?: "CONTACTS" | "CUSTOMERS";

  @IsOptional()
  @IsString()
  @Length(2, 120)
  label!: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  type?: string;

  @IsOptional()
  @IsBoolean()
  required?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  mask?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;

  @IsOptional()
  @IsString()
  @Length(2, 80)
  tabName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  groupName?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  options?: string[];
}
export class ReorderContactCustomFieldsDto {
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID(undefined, { each: true })
  fieldIds!: string[];
}
