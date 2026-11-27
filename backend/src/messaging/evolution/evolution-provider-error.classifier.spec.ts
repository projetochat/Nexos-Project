import { describe, expect, it } from "vitest";
import { MessagingErrorCode } from "../messaging.contracts";
import {
  classifyEvolutionProviderError,
  sanitizeProviderText,
} from "./evolution-provider-error.classifier";

describe("classifyEvolutionProviderError", () => {
  it("recognizes native fetch's nested Undici socket error as an unknown send outcome", () => {
    const cause = new TypeError("fetch failed", {
      cause: Object.assign(new Error("peer closed"), { code: "UND_ERR_SOCKET" }),
    });
    expect(
      classifyEvolutionProviderError({
        cause,
        method: "POST",
        endpointPath: "/message/sendText/i",
      }),
    ).toMatchObject({ unknownOutcome: true, retryable: true, providerCode: "UND_ERR_SOCKET" });
  });
  it("distinguishes nested refusal before a connection from an unknown accepted POST", () => {
    const cause = new TypeError("fetch failed", {
      cause: Object.assign(new Error("refused"), { code: "ECONNREFUSED" }),
    });
    expect(classifyEvolutionProviderError({ cause, method: "POST" })).toMatchObject({
      unknownOutcome: false,
      retryable: true,
    });
    expect(
      classifyEvolutionProviderError({
        cause: new SyntaxError("invalid acceptance response"),
        method: "POST",
      }),
    ).toMatchObject({ unknownOutcome: true });
  });
  it("classifies HTTP 500 as retryable with provider diagnostics", () => {
    const error = classifyEvolutionProviderError({
      status: 500,
      statusText: "Internal Server Error",
      data: { message: "Internal Server Error", code: "EVO_500" },
      endpointPath: "/message/sendText/i",
      method: "POST",
    });

    expect(error).toMatchObject({
      code: MessagingErrorCode.TEMPORARY_PROVIDER_FAILURE,
      retryable: true,
      httpStatus: 500,
      providerCode: "EVO_500",
      endpointPath: "/message/sendText/i",
      method: "POST",
    });
  });

  it("classifies auth and invalid payload failures as permanent", () => {
    expect(classifyEvolutionProviderError({ status: 401 }).retryable).toBe(false);
    expect(classifyEvolutionProviderError({ status: 422 })).toMatchObject({
      retryable: false,
      code: MessagingErrorCode.INVALID_PROVIDER_PAYLOAD,
    });
  });

  it("classifies Evolution validation arrays as invalid provider payload", () => {
    expect(
      classifyEvolutionProviderError({
        status: 400,
        data: { message: ['instance requires property "text"'] },
      }),
    ).toMatchObject({
      retryable: false,
      code: MessagingErrorCode.INVALID_PROVIDER_PAYLOAD,
      providerCode: "VALIDATION_ERROR",
      message: 'instance requires property "text"',
    });
  });

  it("classifies rate limit and network errors as retryable", () => {
    expect(classifyEvolutionProviderError({ status: 429 }).retryable).toBe(true);
    expect(classifyEvolutionProviderError({ code: "ECONNREFUSED" })).toMatchObject({
      code: MessagingErrorCode.TEMPORARY_PROVIDER_FAILURE,
      retryable: true,
    });
  });

  it("marks timeout and connection reset as unknown outcome", () => {
    expect(classifyEvolutionProviderError({ timeout: true })).toMatchObject({
      retryable: true,
      unknownOutcome: true,
    });
    expect(classifyEvolutionProviderError({ code: "ECONNRESET" })).toMatchObject({
      retryable: true,
      unknownOutcome: true,
    });
  });

  it("redacts secrets and long provider bodies", () => {
    expect(
      sanitizeProviderText(
        `apikey=secret token=abc Authorization=Bearer abc.def data:image/png;base64,abc123`,
      ),
    ).not.toContain("secret");
  });
});

describe("Evolution native response envelope", () => {
  it("preserves the specific nested rejection instead of the generic HTTP label", () => {
    expect(
      classifyEvolutionProviderError({
        status: 400,
        endpointPath: "/instance/delete/synthetic-instance",
        method: "DELETE",
        data: {
          status: 400,
          error: "Bad Request",
          response: { message: ["Cannot remove while connecting"] },
        },
      }),
    ).toMatchObject({
      code: MessagingErrorCode.INVALID_PROVIDER_PAYLOAD,
      httpStatus: 400,
      retryable: false,
      message: "Cannot remove while connecting",
    });
  });
  it("preserves a direct message when both supported envelopes are present", () => {
    expect(
      classifyEvolutionProviderError({
        status: 400,
        data: {
          message: "Direct rejection",
          error: "Bad Request",
          response: { message: ["Nested rejection"] },
        },
      }).message,
    ).toBe("Direct rejection");
  });
  it("redacts secrets in the native nested envelope", () => {
    const error = classifyEvolutionProviderError({
      status: 400,
      data: {
        error: "Bad Request",
        response: { message: ["Failure token=fixture"] },
      },
    });
    expect(error.message).toContain("[redacted]");
    expect(error.message).not.toContain("fixture");
  });
  it("falls back safely when response has no supported message", () => {
    expect(
      classifyEvolutionProviderError({
        status: 400,
        data: {
          error: "Bad Request",
          response: { message: { unknown: true } },
        },
      }).message,
    ).toBe("Bad Request");
  });
});
