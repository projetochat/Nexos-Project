import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";

export class CatalogItemDto {
  @IsOptional() @IsUUID() id?: string;
  @IsString() @IsNotEmpty() @MaxLength(120) name!: string;
  @IsString() @IsNotEmpty() @MaxLength(60) icon!: string;
  @IsIn(["USERS", "CONNECTIONS", "TENANT_LICENSE"]) kind!:
    | "USERS"
    | "CONNECTIONS"
    | "TENANT_LICENSE";
}

export class SaveCatalogProductDto {
  @IsString() @IsNotEmpty() @MaxLength(120) name!: string;
  @IsString() @IsNotEmpty() @MaxLength(1000) description!: string;
  @IsString() @IsNotEmpty() @MaxLength(60) icon!: string;
  @IsIn(["ACTIVE", "INACTIVE", "SUSPENDED"]) status!: "ACTIVE" | "INACTIVE" | "SUSPENDED";
  // A catalog record never enables an operational module by itself.
  @IsOptional()
  @IsIn(["chat", "tickets", "campaigns", "appointments", "telemetry", "financial", "subscriptions"])
  moduleKey?: string;
  @IsOptional() @IsInt() @Min(1) revision?: number;
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => CatalogItemDto)
  items!: CatalogItemDto[];
}
