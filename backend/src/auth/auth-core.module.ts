import { EmailModule } from "../email/email.module";
import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { AuthService } from "./auth.service";
import { AccessValidationModule } from "./access-validation.module";

/** Identity/legacy Control issuance only. Other domain APIs use AccessValidationModule. */
@Module({
  imports: [JwtModule.register({}), AccessValidationModule, EmailModule],
  providers: [AuthService],
  exports: [AuthService, AccessValidationModule],
})
export class AuthCoreModule {}
