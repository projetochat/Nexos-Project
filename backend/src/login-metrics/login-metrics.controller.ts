import { Body, Controller, Headers, Inject, Post } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../prisma/prisma.service";
import { collectLoginMetrics, type MetricHeaders } from "./index";

@Controller("login-metrics/v1")
export class LoginMetricsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}
  @Post("events")
  events(@Body() body: unknown, @Headers() headers: MetricHeaders) {
    return collectLoginMetrics(
      this.prisma,
      this.config,
      "/api/login-metrics/v1/events",
      body,
      headers,
    );
  }
  @Post("counts")
  counts(@Body() body: unknown, @Headers() headers: MetricHeaders) {
    return collectLoginMetrics(
      this.prisma,
      this.config,
      "/api/login-metrics/v1/counts",
      body,
      headers,
    );
  }
}
