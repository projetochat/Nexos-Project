import { IsBoolean, IsInt, IsISO8601, IsUUID, Matches, Min, ValidateIf } from "class-validator";
export class UpdateMembershipVacationDto {
  @IsBoolean()
  enabled!: boolean;
  @ValidateIf((object) => object.enabled)
  @IsISO8601({ strict: true })
  @Matches(/(?:Z|[+-]\d{2}:\d{2})$/)
  startsAt?: string | null;
  @ValidateIf((object) => object.enabled)
  @IsISO8601({ strict: true })
  @Matches(/(?:Z|[+-]\d{2}:\d{2})$/)
  endsAt?: string | null;
  @ValidateIf((object) => object.enabled)
  @IsUUID("4")
  substituteMembershipId?: string | null;
  @IsBoolean()
  redirectNewConversations!: boolean;
  @IsBoolean()
  preservePreferredSignature!: boolean;
  @IsInt()
  @Min(0)
  version!: number;
}
