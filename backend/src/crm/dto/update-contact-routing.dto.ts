import { IsBoolean, IsInt, IsOptional, IsUUID, Min, ValidateIf } from "class-validator";
export class UpdateContactRoutingDto {
  @ValidateIf((_object, value) => value !== null)
  @IsUUID("4")
  preferredMembershipId!: string | null;
  @IsOptional()
  @IsBoolean()
  allowVacationSubstitution?: boolean;
  @IsInt()
  @Min(0)
  version!: number;
}
