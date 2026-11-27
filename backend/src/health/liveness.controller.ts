import { Controller, Get } from "@nestjs/common";
import { processLiveness } from "./liveness";

@Controller("health")
export class LivenessController {
  @Get("live")
  liveness() {
    return processLiveness();
  }
}
