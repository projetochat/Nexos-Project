import { IsIn, IsOptional, IsUUID } from "class-validator";
export class RemoveConnectionOperationDto {
  @IsUUID("4") requestId!: string;
  @IsOptional() @IsUUID("4") destinationId?: string;
  @IsIn(["REMOVER"]) confirmation!: "REMOVER";
}
