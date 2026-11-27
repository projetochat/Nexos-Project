import { IsBoolean, IsOptional, IsUUID } from "class-validator";
export class PlanConnectionMigrationDto {
  @IsUUID() destinationId!: string;
}
export class ApplyConnectionMigrationDto {
  @IsUUID() token!: string;
  @IsOptional() @IsBoolean() deleteSource?: boolean;
}
