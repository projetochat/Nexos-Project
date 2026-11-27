import { Module } from "@nestjs/common";
import { LivenessController } from "./liveness.controller";

/** Safe to compose without starting business providers or external connections. */
@Module({ controllers: [LivenessController] })
export class LivenessModule {}
