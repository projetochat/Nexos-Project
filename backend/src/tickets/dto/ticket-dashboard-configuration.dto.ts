import { IsInt, IsObject, IsOptional, IsArray, Min } from "class-validator";
export class TicketDashboardConfigurationDto {
  @IsInt() @Min(0) expectedRevision!: number;
  @IsObject() widgets!: Record<string, boolean>;
  @IsOptional() @IsArray() components?: unknown[];
}
