import type { RequestHandler } from "express";

/** Deny new HTTP work when ownership cannot be proven. This does not cancel in-flight work. */
export function ownershipHttpAdmission(isAdmitted?: () => boolean): RequestHandler {
  return (request, response, next) => {
    if (
      isAdmitted === undefined ||
      (request.method === "GET" && request.path === "/api/health/live")
    ) {
      next();
      return;
    }
    let allowed = false;
    try {
      allowed = isAdmitted() === true;
    } catch {
      /* Fail closed without exposing the error. */
    }
    if (allowed) {
      next();
      return;
    }
    const requestId = request.headers?.["x-request-id"];
    response.status(503).json({
      ...(typeof requestId === "string" && /^[A-Za-z0-9._:-]{1,64}$/.test(requestId)
        ? { requestId }
        : {}),
      code: "PROCESSOR_UNAVAILABLE",
      message: "O serviço está temporariamente indisponível. Tente novamente em alguns instantes.",
    });
  };
}
