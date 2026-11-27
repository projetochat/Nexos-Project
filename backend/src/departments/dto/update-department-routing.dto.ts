import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsUUID,
  Min,
} from "class-validator";
import type { RoutingMode } from "../../conversations/conversation-routing-policy";
export class UpdateDepartmentRoutingDto {
  @IsIn(["free", "sequential", "availability", "manual"])
  mode!: RoutingMode;
  @IsBoolean()
  onlineOnly!: boolean;
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(1000)
  @IsUUID("4", { each: true })
  participantIds!: string[];
  @IsInt()
  @Min(0)
  version!: number;
}
