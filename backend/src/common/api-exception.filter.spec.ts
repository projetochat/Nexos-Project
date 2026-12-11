import { Logger, type ArgumentsHost } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { Prisma } from "../generated/prisma";
import { ApiExceptionFilter, mapApiError } from "./api-exception.filter";
import { MessagingErrorCode, MessagingProviderError } from "../messaging/messaging.contracts";

describe("mapApiError", () => {
  it.each([
    ["known", "P2024"],
    ["known", "P2037"],
    ["initialization", "P2037"],
  ])(
    "isolates database connection saturation (%s, %s) as temporary unavailability",
    (kind, code) => {
      const error =
        kind === "initialization"
          ? new Prisma.PrismaClientInitializationError(
              "private connection limit details",
              "test",
              code,
            )
          : new Prisma.PrismaClientKnownRequestError(
              "private database URL and connection details must never escape",
              { code, clientVersion: "test", meta: { connection_limit: 2 } },
            );
      const mapped = mapApiError(error);
      expect(mapped).toEqual({
        status: 503,
        code: "DATABASE_UNAVAILABLE",
        message:
          "O serviço está temporariamente indisponível. Tente novamente em alguns instantes.",
      });
    },
  );
  it("keeps WhatsApp rate limits out of the generic internal-error response", () => {
    const mapped = mapApiError(
      new MessagingProviderError(MessagingErrorCode.RATE_LIMITED, "rate-overlimit", true, 429),
    );

    expect(mapped).toMatchObject({ status: 429, code: MessagingErrorCode.RATE_LIMITED });
    expect(mapped.message).toContain("limitando temporariamente");
  });

  it("returns a recoverable message when a WhatsApp action cannot be confirmed", () => {
    const mapped = mapApiError(
      new MessagingProviderError(
        MessagingErrorCode.TEMPORARY_PROVIDER_FAILURE,
        "timeout",
        true,
        504,
      ),
    );

    expect(mapped).toMatchObject({
      status: 503,
      code: MessagingErrorCode.TEMPORARY_PROVIDER_FAILURE,
    });
    expect(mapped.message).toContain("concluir esta ação");
  });
});

describe("ApiExceptionFilter", () => {
  it.each([
    ["known", "P2028"],
    ["known", "P2028 private-token"],
    ["initialization", "P1001"],
  ])("records only validated internal codes (%s, %s), without diagnostic data", (kind, code) => {
    const log = vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    try {
      const json = vi.fn();
      const status = vi.fn(() => ({ json }));
      const host = {
        switchToHttp: () => ({
          getRequest: () => ({
            headers: { "x-request-id": "trace-safe" },
            method: "POST",
            route: { path: "/messages/:id" },
          }),
          getResponse: () => ({ status }),
        }),
      } as unknown as ArgumentsHost;
      const error =
        kind === "initialization"
          ? new Prisma.PrismaClientInitializationError(
              "private initialization secret",
              "private-version",
              code,
            )
          : new Prisma.PrismaClientKnownRequestError(
              "postgresql://private:secret@host/database SELECT private FROM customer",
              {
                code,
                clientVersion: "private-version",
                meta: { token: "private-token", email: "private@example.invalid" },
              },
            );
      new ApiExceptionFilter().catch(error, host);
      const entry = JSON.parse(log.mock.calls.at(-1)![0] as string);
      if (/^P[0-9]{4}$/.test(code)) expect(entry.prismaCode).toBe(code);
      else expect(entry).not.toHaveProperty("prismaCode");
      expect(entry.requestId).toBe("trace-safe");
      expect(JSON.stringify(entry)).not.toMatch(
        /private|secret|SELECT|customer|postgresql|example/,
      );
      expect(status).toHaveBeenCalledWith(500);
      expect(json.mock.calls[0][0]).not.toHaveProperty("prismaCode");
      expect(json.mock.calls[0][0].code).toBe("INTERNAL_ERROR");
    } finally {
      log.mockRestore();
    }
  });
  it("returns a sanitized response correlated with the request id for an expired transaction", () => {
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const host = {
      switchToHttp: () => ({
        getRequest: () => ({
          headers: { "x-request-id": "local-onboarding-p2028" },
          method: "POST",
          originalUrl: "/api/messaging/connections/evolution",
        }),
        getResponse: () => ({ status }),
      }),
    } as unknown as ArgumentsHost;
    const error = new Prisma.PrismaClientKnownRequestError(
      "Transaction already closed: A query cannot be executed on an expired transaction.",
      { code: "P2028", clientVersion: "test" },
    );

    new ApiExceptionFilter().catch(error, host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      requestId: "local-onboarding-p2028",
      code: "INTERNAL_ERROR",
      message: "Não foi possível concluir a ação agora. Tente novamente em alguns instantes.",
    });
  });
});
