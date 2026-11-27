import { IsIn, IsOptional, IsString, MaxLength } from "class-validator";
import { PaginationDto } from "./pagination.dto";

export class ListContactsQueryDto extends PaginationDto {
  @IsOptional() @IsIn(["all", "active", "inactive"]) status?: "all" | "active" | "inactive";
  @IsOptional() @IsString() @MaxLength(16384) contactFilters?: string;
  @IsOptional()
  @IsIn(["all", "linked", "unlinked"])
  linked?: "all" | "linked" | "unlinked" = "all";

  @IsOptional()
  @IsString()
  instance?: string;

  @IsOptional()
  @IsString()
  priorityInstance?: string;

  @IsOptional()
  @IsString()
  department?: string;

  @IsOptional()
  @IsString()
  customerDepartmentId?: string;

  @IsOptional()
  @IsString()
  customerId?: string;

  @IsOptional()
  @IsString()
  tagId?: string;

  @IsOptional()
  @IsIn([
    "name",
    "customer",
    "instance",
    "phone",
    "email",
    "profile",
    "active",
    "createdAt",
    "updatedAt",
  ])
  sortBy?:
    | "name"
    | "customer"
    | "instance"
    | "phone"
    | "email"
    | "profile"
    | "active"
    | "createdAt"
    | "updatedAt" = "name";
  @IsOptional()
  @IsIn(["asc", "desc"])
  sortDirection?: "asc" | "desc" = "asc";
}
